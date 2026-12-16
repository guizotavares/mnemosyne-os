alter table mesa_private.network_state add column if not exists access_mode text check(access_mode in ('available','locked'));
alter table mesa_private.network_state add column if not exists marks jsonb not null default '{}';

-- Update the existing validator and projection without rewriting stored drafts or live state.
create or replace function mesa_private.check_network(m jsonb)
returns void language plpgsql immutable set search_path='' as $$
declare n jsonb; e jsonb; ids uuid[]; k text; links text[]:='{}'; pair text; edge_ids uuid[]:='{}';
begin
 if jsonb_typeof(m->'nodes') is distinct from 'array' or jsonb_typeof(m->'edges') is distinct from 'array'
 or jsonb_typeof(m->'runners') is distinct from 'array' then raise invalid_parameter_value;end if;
 select array_agg((x->>'id')::uuid) into ids from jsonb_array_elements(m->'nodes') x;
 if cardinality(ids)<>(select count(distinct u) from unnest(ids) u) then raise invalid_parameter_value;end if;
 for n in select value from jsonb_array_elements(m->'nodes') loop
  if (n->>'id')::uuid::text is distinct from n->>'id' or (n->>'id') is null
    or jsonb_typeof(n->'visible') is distinct from 'boolean'
    or jsonb_typeof(n->'x') is distinct from 'number' or jsonb_typeof(n->'y') is distinct from 'number'
    or abs((n->>'x')::numeric)>10000000 or abs((n->>'y')::numeric)>10000000
    or not coalesce(n->>'type' in ('entry','firewall','ice','device','file','node'),false)
    or not coalesce(n->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(n->'name') is distinct from 'string' or length(trim(n->>'name')) not between 1 and 160
    then raise invalid_parameter_value;end if;
  if n ? 'annotations' and (jsonb_typeof(n->'annotations')<>'string' or length(n->>'annotations')>8100) then raise invalid_parameter_value;end if;
  foreach k in array array['width','height','health'] loop
   if n ? k and (jsonb_typeof(n->k)<>'number' or (n->>k)!~'^[0-9]{1,4}$' or (n->>k)::int not between
     (case k when 'width' then 180 when 'height' then 120 else 1 end) and (case when k='health' then 99 else 1200 end))
   then raise invalid_parameter_value;end if;
  end loop;
  if n ? 'controls' then
    if jsonb_typeof(n->'controls')<>'array' or jsonb_array_length(n->'controls')>40 then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(n->'controls') c where
     jsonb_typeof(c->'id') is distinct from 'string' or (c->>'id')::uuid::text<>c->>'id'
     or jsonb_typeof(c->'label') is distinct from 'string' or length(c->>'label')>80
     or jsonb_typeof(c->'max') is distinct from 'number' or (c->>'max')!~'^[1-9][0-9]?$'
     or c-array['id','label','max']<>'{}'::jsonb)
    or (select count(distinct c->>'id') from jsonb_array_elements(n->'controls') c)<>jsonb_array_length(n->'controls')
    then raise invalid_parameter_value;end if;
  end if;
  foreach k in array array['description','defense','effect','status','attack','breath'] loop
   if n ? k and (jsonb_typeof(n->k)<>'string' or length(n->>k)>4000) then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 for e in select value from jsonb_array_elements(m->'edges') loop
  pair:=least(e->>'source',e->>'target')||greatest(e->>'source',e->>'target');
  if not coalesce((e->>'source')::uuid=any(ids) and (e->>'target')::uuid=any(ids),false)
    or e->>'source'=e->>'target' or (e->>'source')::uuid::text<>e->>'source' or (e->>'target')::uuid::text<>e->>'target'
    or (e->>'id') is null or (e->>'id')::uuid=any(edge_ids) or pair=any(links)
    or not coalesce(e->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(e->'label') is distinct from 'string' or length(e->>'label')>160 then raise invalid_parameter_value; end if;
  edge_ids:=array_append(edge_ids,(e->>'id')::uuid);links:=array_append(links,pair);
 end loop;
end $$;

-- Accessible means one visible edge away from an entry or a manually released node.
create or replace function mesa_private.network_view(m jsonb,admin boolean,actor uuid,keep_live boolean)
returns jsonb language sql stable set search_path='' as $$
 with nodes as materialized (
  select n,ord,n->>'id' id,(n->>'visible')::boolean visible,
   case when n->>'type'='entry' then true else coalesce(s.hacked,false) end opened,
   s.access_mode,s.marks,coalesce(s.status,n->>'status','') status,coalesce(s.version,1) version
  from jsonb_array_elements(m->'nodes') with ordinality t(n,ord)
  left join mesa_private.network_state s on keep_live and s.module_id=(m->>'id')::uuid and s.node_id=(n->>'id')::uuid
  where admin or (n->>'visible')::boolean
 ), links as materialized (
  select e,t.ord,a.id a,b.id b,a.opened and a.visible a_open,b.opened and b.visible b_open
  from jsonb_array_elements(m->'edges') with ordinality t(e,ord)
  join nodes a on a.id=e->>'source' join nodes b on b.id=e->>'target'
 ), reachable as (
  select a id from links where b_open union select b from links where a_open
 )
 select jsonb_build_object('control',admin or coalesce((m->'runners') ? actor::text,false),
 'nodes',coalesce((select jsonb_agg(jsonb_build_object(
 'id',id,'name',n->'name','type',n->'type','visible',visible,'color',n->'color','x',n->'x','y',n->'y',
 'defense',n->'defense','description',n->'description','effect',n->'effect',
 'attack',case when n->>'type'='ice' then n->'attack' end,
 'breath',case when n->>'type'='ice' then n->'breath' end,
 'annotations',n->'annotations','width',n->'width','height',n->'height','health',n->'health',
 'controls',n->'controls','override',access_mode,
 'marks', (select jsonb_object_agg(k,v) from jsonb_each(marks) m(k,v) where
    (n->>'type'='ice' and k in ('health','alert')) or exists(select from jsonb_array_elements(n->'controls') c where c->>'id'=k)),
 'status',status,'version',version,'access',case when n->>'type'='entry' then 'entry' when opened then 'hacked'
 when access_mode is not null then access_mode when id in (select id from reachable) then 'available' else 'locked' end) order by ord) from nodes),'[]'),
 'edges',coalesce((select jsonb_agg(jsonb_build_object('id',e->'id','source',a,'target',b,'color',e->'color','label',e->'label') order by ord) from links),'[]'))
$$;

create or replace function public.set_node_control(p_revision int,p_module uuid,p_node uuid,p_version int,p_key text,p_value int)
returns void language plpgsql security definer set search_path='' as $$
declare a mesa_private.memberships; m jsonb; n jsonb; admin boolean; cap int;
begin
 select * into a from mesa_private.memberships where user_id=auth.uid() and active for share;
 if not found then raise insufficient_privilege;end if;
 admin:=a.role='director';
 perform from public.scene_signal where revision=p_revision for update;
 if not found then raise exception 'A cena mudou.' using errcode='40001';end if;
 select x into m from mesa_private.active_scene l cross join lateral jsonb_array_elements(l.modules) x
 where x->>'kind'='net' and x->>'id'=p_module::text;
 if m is null or (not admin and not coalesce(mesa_private.scene_shows(m,'name') and (m->'runners') ? a.character_id::text,false)) then raise insufficient_privilege;end if;
 select x into n from jsonb_array_elements(mesa_private.network_view(m,admin,a.character_id,true)->'nodes') x where x->>'id'=p_node::text;
 if n is null or p_key is null or p_value is null then raise insufficient_privilege;end if;
 if p_key in ('locked','available','auto','hacked') then
   if n->>'access'='entry' or (not admin and (p_key in ('locked','available') or
       (p_key='auto' and n->>'access'<>'hacked') or (p_key='hacked' and n->>'access'<>'available'))) then raise insufficient_privilege;end if;
   update mesa_private.network_state set hacked=p_key='hacked',access_mode=case when p_key in ('locked','available') then p_key end,version=version+1
   where module_id=p_module and node_id=p_node and version=p_version;
 else
   if n->>'type'='ice' and p_key in ('health','alert') then
     cap:=case when p_key='alert' then 1 when n->>'health' is not null then (n->>'health')::int
       when n->>'breath' ~ '^[1-9][0-9]?$' then (n->>'breath')::int end;
   else select (c->>'max')::int into cap from jsonb_array_elements(n->'controls') c where c->>'id'=p_key;end if;
   if cap is null or p_value not between 0 and cap then raise invalid_parameter_value;end if;
   update mesa_private.network_state set marks=jsonb_set(marks,array[p_key],to_jsonb(p_value)),version=version+1
   where module_id=p_module and node_id=p_node and version=p_version;
 end if;
 if not found then raise exception 'O nó mudou. Confira a rede.' using errcode='40001';end if;
 update public.scene_signal set seq=seq+1 where singleton;
end $$;
revoke all on function public.set_node_control(int,uuid,uuid,int,text,int) from public,anon,authenticated;
grant execute on function public.set_node_control(int,uuid,uuid,int,text,int) to authenticated;
