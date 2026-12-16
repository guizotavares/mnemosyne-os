create table if not exists mesa_private.invasion(
 id uuid primary key default gen_random_uuid(), scene uuid not null, module uuid not null,
 node uuid, at timestamptz default clock_timestamp(), change text not null);
create index if not exists invasion_recent on mesa_private.invasion(scene,module,at desc);
revoke all on mesa_private.invasion from public,anon,authenticated;
create or replace function mesa_private.log_network() returns trigger language plpgsql set search_path='' as $$
declare msg text; n uuid; src uuid;
begin
 select source into src from mesa_private.active_scene;
 if src is null then return new;end if;
 if tg_table_name='scene_states' then
  if new.field<>'trace' or old.value=new.value then return new;end if;
  msg:='Rastreio '||old.value::text||' → '||new.value::text;
 else
  n:=new.node_id;
  msg:=case when new.hacked is distinct from old.hacked or new.access_mode is distinct from old.access_mode then
    case when new.hacked then 'Hackeado' when new.access_mode='available' then 'Acessível' when new.access_mode='locked' then 'Bloqueado' else 'Acesso automático' end
   when new.status is distinct from old.status then 'Estado alterado'
   when new.marks is distinct from old.marks then
    (select string_agg(case k when 'health' then 'Fôlego' else 'Marcador' end||' '||coalesce(old.marks->>k,'0')||' → '||v,', ')
     from jsonb_each_text(new.marks) f(k,v) where old.marks->>k is distinct from v) end;
 end if;
 if msg is not null then insert into mesa_private.invasion(scene,module,node,change) values(src,new.module_id,n,msg);end if;
 return new;
end $$;
revoke all on function mesa_private.log_network() from public,anon,authenticated;
drop trigger if exists log_node on mesa_private.network_state;
create trigger log_node after update on mesa_private.network_state for each row execute function mesa_private.log_network();
drop trigger if exists log_trace on mesa_private.scene_states;
create trigger log_trace after update on mesa_private.scene_states for each row execute function mesa_private.log_network();
create or replace function public.invasion_feed(p_module uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a jsonb:=public.my_access(); admin boolean:=a->>'role'='director'; m jsonb; src uuid;
begin
 if a is null then raise insufficient_privilege;end if;
 select l.source,x into src,m from mesa_private.active_scene l cross join lateral jsonb_array_elements(l.modules) x
 where x->>'id'=p_module::text and x->>'kind'='net' and (admin or mesa_private.scene_shows(x,'name'));
 if not found then return '[]';end if;
 return coalesce((select jsonb_agg(r order by at desc) from (
 select i.at,i.change,n->>'name' as name from mesa_private.invasion i left join lateral jsonb_array_elements(m->'nodes') n on n->>'id'=i.node::text
 where i.scene=src and i.module=p_module and ((i.node is null and (admin or mesa_private.scene_shows(m,'trace')))
 or (n is not null and (admin or n->'visible'='true'::jsonb))) order by i.at desc limit 60) r),'[]');
end $$;
revoke all on function public.invasion_feed(uuid) from public,anon;
grant execute on function public.invasion_feed(uuid) to authenticated;
