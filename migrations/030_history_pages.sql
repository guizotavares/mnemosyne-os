-- Page by the first step, never by the newest reroll. Preserve roll_events RLS.
create index if not exists roll_roots_recent on public.roll_events(seq desc) where version=1;
create index if not exists roll_roots_episode on public.roll_events(episode_id,seq desc) where version=1;
create index if not exists roll_roots_character on public.roll_events(character_id,seq desc) where version=1;

create or replace function public.roll_search(p_filters jsonb, p_before bigint default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  with roots as materialized (
    select r.roll_id, r.seq from public.roll_events r
    where r.version=1 and (p_before is null or r.seq<p_before)
      and (case when nullif(p_filters->>'roll','') is not null then
        r.roll_id=(p_filters->>'roll')::uuid
      else
        case coalesce(p_filters->>'person','')
          when '' then true when 'director' then r.character_id is null
          else r.character_id=(p_filters->>'person')::uuid end
        and case coalesce(p_filters->>'episode','')
          when '' then true when 'none' then r.episode_id is null
          else r.episode_id=(p_filters->>'episode')::uuid end
        and (nullif(p_filters->>'kind','') is null or r.result->>'kind'=p_filters->>'kind')
        and (nullif(p_filters->>'bet','') is null or r.result#>>'{roll,bet}'=p_filters->>'bet')
        and (nullif(p_filters->>'level','') is null or r.result->>'kind'='mnemosyne')
      end)
    order by r.seq desc limit 31
  ), page as (select * from roots order by seq desc limit 30)
  select jsonb_build_object(
    'events',coalesce((select jsonb_agg(e order by e.seq desc)
      from public.roll_events e join page p using(roll_id)),'[]'),
    'next',case when (select count(*) from roots)>30 then (select min(seq) from page) end
  )
$$;
revoke all on function public.roll_search(jsonb,bigint) from public,anon;
grant execute on function public.roll_search(jsonb,bigint) to authenticated;

-- Same visibility as invasion_feed. Time plus UUID makes equal timestamps unambiguous.
create or replace function public.invasion_page(p_module uuid, p_before timestamptz default null, p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a jsonb:=public.my_access(); admin boolean:=a->>'role'='director'; m jsonb; src uuid;
begin
 if a is null then raise insufficient_privilege;end if;
 select l.source,x into src,m from mesa_private.active_scene l cross join lateral jsonb_array_elements(l.modules) x
 where x->>'id'=p_module::text and x->>'kind'='net' and (admin or mesa_private.scene_shows(x,'name'));
 if not found then return '[]';end if;
 return coalesce((with visible_nodes as materialized (
   select n->>'id' as id,n->>'name' as name from jsonb_array_elements(m->'nodes') n
   where admin or n->'visible'='true'::jsonb
 ) select jsonb_agg(r order by at desc,id desc) from (
    select i.id,i.at,i.change,n.name from mesa_private.invasion i left join visible_nodes n on n.id=i.node::text
    where i.scene=src and i.module=p_module and (p_before is null or (i.at,i.id)<(p_before,p_id))
    and ((i.node is null and (admin or mesa_private.scene_shows(m,'trace'))) or n.id is not null)
    order by i.at desc,i.id desc limit 61) r),'[]');
end $$;
revoke all on function public.invasion_page(uuid,timestamptz,uuid) from public,anon;
grant execute on function public.invasion_page(uuid,timestamptz,uuid) to authenticated;
