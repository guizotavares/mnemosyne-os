-- Persist an independently versioned layout per draft scene, without exposing private cards.
-- Seed from the active layout before changing the switching trigger.
create table if not exists mesa_private.scene_layouts (
  scene_id uuid primary key references mesa_private.scene_drafts(id) on delete cascade,
  layout jsonb,
  version integer not null default 0 check (version >= 0)
);
alter table mesa_private.scene_layouts enable row level security;
revoke all on mesa_private.scene_layouts from public, anon, authenticated;

insert into mesa_private.scene_layouts(scene_id, layout, version)
select source, layout, layout_version
from mesa_private.active_scene
where source is not null and (layout is not null or layout_version > 0)
on conflict(scene_id) do nothing;

-- Keep active_scene as the fast live snapshot, restore each source's saved
-- layout when the director switches scenes (also covers the first INSERT).
create or replace function mesa_private.reset_layout_on_scene_change()
returns trigger language plpgsql set search_path = '' as $func$
begin
  if tg_op = 'INSERT' or old.source is distinct from new.source then
    select stored.layout, stored.version
    into new.layout, new.layout_version
    from mesa_private.scene_layouts stored
    where stored.scene_id = new.source;
    if not found then
      new.layout := null;
      new.layout_version := 0;
    end if;
  end if;
  return new;
end
$func$;
drop trigger if exists scene_layout_reset_source on mesa_private.active_scene;
create trigger scene_layout_reset_source
before insert or update on mesa_private.active_scene
for each row execute function mesa_private.reset_layout_on_scene_change();

-- Preserve all existing validation and permissions; write both snapshots
-- under the same transaction and the same revision/version lock.
create or replace function public.set_scene_layout(
  p_revision integer, p_version integer, p_layout jsonb
)
returns integer language plpgsql security definer set search_path = '' as $func$
declare
  live mesa_private.active_scene;
  keys text[];
  ident text;
  item record;
  modules text[];
  roots text[];
  saved_version integer;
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
    p_layout := jsonb_build_object('tree',p_layout->'tree','dividers',p_layout->'dividers');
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
$func$;

revoke all on function public.set_scene_layout(integer,integer,jsonb)
  from public,anon,authenticated;
grant execute on function public.set_scene_layout(integer,integer,jsonb)
  to authenticated;
