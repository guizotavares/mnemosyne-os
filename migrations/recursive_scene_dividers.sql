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
$function$
