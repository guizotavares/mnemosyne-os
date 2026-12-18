-- Individual divider colors; preserve legacy layouts, director-only writes and player projections.
CREATE OR REPLACE FUNCTION public.set_scene_layout(p_revision integer, p_version integer, p_layout jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  live mesa_private.active_scene;
  keys text[];
  ident text;
  item record;
  modules text[];
  roots text[];
  saved_version integer;
  colors jsonb;
begin
  perform 1 from mesa_private.memberships
    where user_id = auth.uid() and active and role = 'director' for share;
  if not found then raise insufficient_privilege; end if;
  perform 1 from public.scene_signal
    where singleton and revision = p_revision for update;
  if not found then
    raise exception 'A cena mudou. Reabra a organização.' using errcode = '40001';
  end if;
  select * into live from mesa_private.active_scene where singleton for update;
  if not found or live.source is null or live.layout_version is distinct from p_version then
    raise exception 'Organização alterada em outra janela. Atualize a cena.' using errcode = '40001';
  end if;

  if p_layout is not null and p_layout <> 'null'::jsonb then
    if jsonb_typeof(p_layout) <> 'object'
       or jsonb_typeof(p_layout->'dividers') is distinct from 'object'
       or not (p_layout ? 'tree')
       or length(p_layout::text) > 250000 then
      raise exception 'Organização inválida.' using errcode = '22023';
    end if;
    keys := mesa_private.scene_layout_ids(p_layout->'tree');
    if cardinality(keys) <> (select count(distinct x) from unnest(keys) x) then
      raise exception 'Cartões duplicados na organização.' using errcode = '22023';
    end if;
    select coalesce(array_agg(m->>'id'),'{}'::text[]) into modules
      from jsonb_array_elements(live.modules) m;
    for item in select key, value from jsonb_each(p_layout->'dividers') loop
      if item.key !~ '^divider:[0-9a-fA-F-]{36}$'
         or jsonb_typeof(item.value) <> 'string'
         or length(item.value #>> '{}') > 160
         or not (item.key = any(keys)) then
        raise exception 'Divisor inválido.' using errcode = '22023';
      end if;
    end loop;
    colors := coalesce(p_layout->'dividerColors','{}'::jsonb);
    if jsonb_typeof(colors) <> 'object' then
      raise exception 'Cores de divisores inválidas.' using errcode = '22023';
    end if;
    for item in select key, value from jsonb_each(colors) loop
      if not (p_layout->'dividers' ? item.key)
        or jsonb_typeof(item.value) <> 'string'
        or (item.value #>> '{}') !~ '^#[0-9a-fA-F]{6}$' then
        raise exception 'Cor de divisor inválida.' using errcode = '22023';
      end if;
    end loop;
    if (select count(*) from jsonb_object_keys(p_layout->'dividers')) > 100 then
      raise exception 'Divisores demais.' using errcode = '22023';
    end if;
    foreach ident in array keys loop
      if ident like 'divider:%' then
        if not (p_layout->'dividers' ? ident) then
          raise exception 'Divisor não registrado.' using errcode = '22023';
        end if;
      elsif not ident = any(modules) then
        raise exception 'Cartão inexistente no layout.' using errcode = '22023';
      end if;
    end loop;
    select coalesce(array_agg(n->>'id'),'{}'::text[]) into roots
      from jsonb_array_elements(
        case when p_layout->'tree'->>'kind'='vertical'
          then p_layout->'tree'->'children'
          else jsonb_build_array(p_layout->'tree') end
      ) n
      where n->>'kind'='leaf';
    for item in select key from jsonb_object_keys(p_layout->'dividers') key loop
      if not (item.key = any(roots)) then
        raise exception 'Divisor deve ocupar uma linha inteira.' using errcode = '22023';
      end if;
    end loop;
    p_layout := jsonb_build_object('tree',p_layout->'tree','dividers',p_layout->'dividers','dividerColors',colors);
  else
    p_layout := null;
  end if;

  update mesa_private.active_scene
    set layout = p_layout, layout_version = layout_version + 1
    where singleton
    returning layout_version into saved_version;

  insert into mesa_private.scene_layouts(scene_id,layout,version)
    values(live.source,p_layout,saved_version)
    on conflict(scene_id) do update
      set layout = excluded.layout, version = excluded.version;

  update public.scene_signal set seq = seq + 1 where singleton;
  return saved_version;
end
$function$;

CREATE OR REPLACE FUNCTION public.scene_snapshot(p_preview uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
          'dividers',live.layout->'dividers',
          'dividerColors',coalesce(live.layout->'dividerColors','{}'::jsonb)));
    end if;
  end if;
  return result;
end
$function$;
