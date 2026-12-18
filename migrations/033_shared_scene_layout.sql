-- Shared, versioned scene presentation. Private layout tree is never exposed raw to players.
alter table mesa_private.active_scene
  add column if not exists layout jsonb,
  add column if not exists layout_version integer not null default 0;

create or replace function mesa_private.scene_layout_ids(p_node jsonb, p_depth integer default 0)
returns text[] language plpgsql immutable set search_path = '' as $func$
declare child jsonb; found_ids text[] := '{}'::text[]; n integer; axis text;
begin
  if p_node is null or p_node = 'null'::jsonb then return found_ids; end if;
  if p_depth > 48 or jsonb_typeof(p_node) <> 'object' then raise exception 'Invalid scene layout tree' using errcode='22023'; end if;
  axis := p_node->>'kind';
  if axis = 'leaf' then
    if jsonb_typeof(p_node->'id') is distinct from 'string'
      or length(p_node->>'id') not between 1 and 100 then
      raise exception 'Invalid scene layout leaf' using errcode='22023';
    end if;
    return array[p_node->>'id'];
  end if;
  if axis not in ('horizontal','vertical') or jsonb_typeof(p_node->'children') is distinct from 'array' then
    raise exception 'Invalid scene layout group' using errcode='22023';
  end if;
  n := jsonb_array_length(p_node->'children');
  if n < 2 or n > 400 or (axis = 'horizontal' and n > 3) then
    raise exception 'Invalid scene layout group size' using errcode='22023';
  end if;
  for child in select value from jsonb_array_elements(p_node->'children') loop
    found_ids := found_ids || mesa_private.scene_layout_ids(child,p_depth+1);
    if cardinality(found_ids) > 500 then raise exception 'Scene layout too large' using errcode='22023'; end if;
  end loop;
  return found_ids;
end
$func$;

create or replace function mesa_private.scene_layout_visible(p_node jsonb, p_allowed text[])
returns jsonb language plpgsql immutable set search_path = '' as $func$
declare node jsonb; children jsonb := '[]'::jsonb; child jsonb;
begin
  if p_node is null or p_node = 'null'::jsonb then return null; end if;
  if p_node->>'kind' = 'leaf' then
    return case when (p_node->>'id') = any(p_allowed) then p_node else null end;
  end if;
  for node in select value from jsonb_array_elements(p_node->'children') loop
    child := mesa_private.scene_layout_visible(node,p_allowed);
    if child is not null then children := children || jsonb_build_array(child); end if;
  end loop;
  if jsonb_array_length(children) = 0 then return null; end if;
  if jsonb_array_length(children) = 1 then return children->0; end if;
  return jsonb_build_object('kind',p_node->>'kind','children',children);
end
$func$;

create or replace function public.set_scene_layout(p_revision integer, p_version integer, p_layout jsonb)
returns integer language plpgsql security definer set search_path = '' as $func$
declare live mesa_private.active_scene; keys text[]; ident text; item record; modules text[]; roots text[];
begin
  perform 1 from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
  if not found then raise insufficient_privilege; end if;
  perform 1 from public.scene_signal where singleton and revision=p_revision for update;
  if not found then raise exception 'A cena mudou. Reabra a organização.' using errcode='40001'; end if;
  select * into live from mesa_private.active_scene where singleton for update;
  if not found or live.source is null or live.layout_version is distinct from p_version then
    raise exception 'Organização alterada em outra janela. Atualize a cena.' using errcode='40001';
  end if;
  if p_layout is not null and p_layout <> 'null'::jsonb then
    if jsonb_typeof(p_layout) <> 'object' or jsonb_typeof(p_layout->'dividers') is distinct from 'object'
      or not (p_layout ? 'tree') or length(p_layout::text) > 250000 then
      raise exception 'Organização inválida.' using errcode='22023';
    end if;
    keys := mesa_private.scene_layout_ids(p_layout->'tree');
    if cardinality(keys) <> (select count(distinct x) from unnest(keys) x) then
      raise exception 'Cartões duplicados na organização.' using errcode='22023';
    end if;
    select coalesce(array_agg(m->>'id'),'{}'::text[]) into modules
      from jsonb_array_elements(live.modules) m;
    for item in select key, value from jsonb_each(p_layout->'dividers') loop
      if item.key !~ '^divider:[0-9a-fA-F-]{36}$'
        or jsonb_typeof(item.value) <> 'string'
        or length(item.value #>> '{}') > 160
        or not (item.key = any(keys)) then
        raise exception 'Divisor inválido.' using errcode='22023';
      end if;
    end loop;
    if (select count(*) from jsonb_object_keys(p_layout->'dividers')) > 100 then
      raise exception 'Divisores demais.' using errcode='22023';
    end if;
    foreach ident in array keys loop
      if ident like 'divider:%' then
        if not (p_layout->'dividers' ? ident) then raise exception 'Divisor não registrado.' using errcode='22023'; end if;
      elsif not ident = any(modules) then
        raise exception 'Cartão inexistente no layout.' using errcode='22023';
      end if;
    end loop;
    -- Dividers are root-level horizontal boundaries, never embedded in columns.
    select coalesce(array_agg(n->>'id'),'{}'::text[]) into roots from
      jsonb_array_elements(case when p_layout->'tree'->>'kind'='vertical'
        then p_layout->'tree'->'children'
        else jsonb_build_array(p_layout->'tree') end) n
      where n->>'kind'='leaf';
    for item in select key from jsonb_object_keys(p_layout->'dividers') key loop
      if not (item.key = any(roots)) then
        raise exception 'Divisor deve ocupar uma linha inteira.' using errcode='22023';
      end if;
    end loop;
    p_layout := jsonb_build_object('tree',p_layout->'tree','dividers',p_layout->'dividers');
  else
    p_layout := null;
  end if;
  update mesa_private.active_scene set layout=p_layout, layout_version=layout_version+1 where singleton
    returning layout_version into p_version;
  update public.scene_signal set seq=seq+1 where singleton;
  return p_version;
end
$func$;

revoke all on function mesa_private.scene_layout_ids(jsonb,integer),mesa_private.scene_layout_visible(jsonb,text[]) from public,anon,authenticated;
revoke all on function public.set_scene_layout(integer,integer,jsonb) from public,anon,authenticated;
grant execute on function public.set_scene_layout(integer,integer,jsonb) to authenticated;

create or replace function mesa_private.reset_layout_on_scene_change()
returns trigger language plpgsql set search_path = '' as $func$
begin
  if old.source is distinct from new.source then
    new.layout := null;
    new.layout_version := 0;
  end if;
  return new;
end
$func$;
drop trigger if exists scene_layout_reset_source on mesa_private.active_scene;
create trigger scene_layout_reset_source before update on mesa_private.active_scene
for each row execute function mesa_private.reset_layout_on_scene_change();

create or replace function public.scene_snapshot(p_preview uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $func$
declare a jsonb:=public.my_access(); admin boolean:=a->>'role'='director';
  live mesa_private.active_scene; draft mesa_private.scene_drafts; result jsonb;
  viewed jsonb; allowed text[];
begin
  if a is null then raise insufficient_privilege; end if;
  select * into live from mesa_private.active_scene;
  select jsonb_build_object('seq',seq,'revision',revision) into result from public.scene_signal;
  if p_preview is not null then
    if not admin then raise insufficient_privilege; end if;
    select * into strict draft from mesa_private.scene_drafts where id=p_preview;
    return result || jsonb_build_object('draftVersion',draft.version) ||
      mesa_private.scene_view(draft.name,draft.modules,false,null,live.source=p_preview);
  end if;
  if live.source is null then return result; end if;
  if admin then
    select * into strict draft from mesa_private.scene_drafts where id=live.source;
    result := result || jsonb_build_object('source',live.source,'draftVersion',draft.version,
      'unpublished',draft.name is distinct from live.name or draft.modules is distinct from live.modules);
  end if;
  viewed := mesa_private.scene_view(live.name,live.modules,admin,(a->>'character_id')::uuid,true);
  result := result || viewed || jsonb_build_object('layoutVersion',live.layout_version);
  if live.layout is not null then
    if admin then
      result := result || jsonb_build_object('layout',live.layout);
    else
      select coalesce(array_agg(m->>'id'),'{}'::text[]) into allowed from jsonb_array_elements(viewed->'modules') m;
      select allowed || coalesce(array_agg(k),'{}'::text[]) into allowed
        from jsonb_object_keys(live.layout->'dividers') k;
      result := result || jsonb_build_object('layout',
        jsonb_build_object('tree',mesa_private.scene_layout_visible(live.layout->'tree',allowed),
          'dividers',live.layout->'dividers'));
    end if;
  end if;
  return result;
end
$func$;
revoke all on function public.scene_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.scene_snapshot(uuid) to authenticated;
