-- Only the existing scene signal goes to Realtime.
create table if not exists mesa_private.network_state(
 module_id uuid not null,node_id uuid not null,hacked boolean not null default false,
 status text not null default '',version int not null default 1,primary key(module_id,node_id)
);
revoke all on mesa_private.network_state from public,anon,authenticated;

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
  foreach k in array array['description','defense','effect','status'] loop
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
   coalesce(s.status,n->>'status','') status,coalesce(s.version,1) version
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
 'status',status,'version',version,'access',case when n->>'type'='entry' then 'entry' when opened then 'hacked'
 when id in (select id from reachable) then 'available' else 'locked' end) order by ord) from nodes),'[]'),
 'edges',coalesce((select jsonb_agg(jsonb_build_object('id',e->'id','source',a,'target',b,'color',e->'color','label',e->'label') order by ord) from links),'[]'))
$$;

create or replace function public.change_network_node(p_revision int,p_module uuid,p_node uuid,p_version int,p_hacked boolean,p_status text)
returns void language plpgsql security definer set search_path='' as $$
declare a mesa_private.memberships; m jsonb; n jsonb; admin boolean;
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
 if n is null or (p_hacked is null)=(p_status is null) or length(p_status)>4000 then raise insufficient_privilege;end if;
 if p_hacked is not null and (n->>'access')<>(case when p_hacked then 'available' else 'hacked' end) then
  raise exception 'O nó não está disponível para esta ação.' using errcode='40001';end if;
 update mesa_private.network_state set hacked=coalesce(p_hacked,hacked),status=coalesce(p_status,status),version=version+1
 where module_id=p_module and node_id=p_node and version=p_version;
 if not found then raise exception 'O nó mudou. Confira a rede.' using errcode='40001';end if;
 update public.scene_signal set seq=seq+1 where singleton;
end $$;
revoke all on function mesa_private.check_network(jsonb),mesa_private.network_view(jsonb,boolean,uuid,boolean),public.change_network_node(int,uuid,uuid,int,boolean,text) from public,anon,authenticated;
grant execute on function public.change_network_node(int,uuid,uuid,int,boolean,text) to authenticated;
create or replace function mesa_private.scene_fields(kind text) returns text[] language sql immutable set search_path='' as $$
 select case kind when 'net' then array['trace'] when 'chase' then array['progress','speed'] when 'enemy' then array['breath','status'] when 'hack' then array['status'] end
$$;
create or replace function mesa_private.scene_limit(m jsonb,k text) returns int language sql immutable set search_path='' as $$
 select case k when 'trace' then 6 when 'progress' then (m->>'goal')::int when 'speed' then 6 when 'breath' then (m->>'capacity')::int end
$$;
create or replace function public.save_scene(p_id uuid,p_version int,p_name text,p_notes text,p_modules jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $$;
create or replace function mesa_private.scene_view(p_name text,p_modules jsonb,p_director boolean,p_character uuid,p_keep boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective']
    when 'hack' then array['description','subject','defense','cost']
    else array['description','defense','attack','ability'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $$;
create or replace function public.publish_scene(p_id uuid,p_version int,p_seq bigint)
returns void language plpgsql security definer set search_path='' as $$
declare d mesa_private.scene_drafts; m jsonb; k text; previous uuid; v jsonb;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 perform from public.scene_signal where seq=p_seq for update;
 if not found then raise exception 'A mesa mudou. Confira a cena antes de publicar.' using errcode='40001';end if;
 select * into d from mesa_private.scene_drafts where id=p_id and version=p_version for share;
 if not found then raise exception 'O rascunho mudou. Reabra a cena.' using errcode='40001';end if;
 select source into previous from mesa_private.active_scene;
 delete from mesa_private.scene_states s where previous is distinct from p_id or not exists(
  select from jsonb_array_elements(d.modules) m2 where (m2->>'id')::uuid=s.module_id and s.field=any(mesa_private.scene_fields(m2->>'kind')));
 if previous is distinct from p_id then delete from mesa_private.network_state;
 else
  delete from mesa_private.network_state s where not exists(
   select from jsonb_array_elements(d.modules) mod cross join lateral jsonb_array_elements(mod->'nodes') n
   where mod->>'kind'='net' and mod->>'id'=s.module_id::text and n->>'id'=s.node_id::text);
 end if;
 for m in select value from jsonb_array_elements(d.modules) loop
  if m->>'kind'='net' then
   perform mesa_private.check_network(m);
   insert into mesa_private.network_state(module_id,node_id,status)
    select (m->>'id')::uuid,(n->>'id')::uuid,coalesce(n->>'status','') from jsonb_array_elements(m->'nodes') n
    on conflict do nothing;
  end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   insert into mesa_private.scene_states(module_id,field,value) values((m->>'id')::uuid,k,m->'initial'->k) on conflict do nothing;
   select value into strict v from mesa_private.scene_states where module_id=(m->>'id')::uuid and field=k;
   perform mesa_private.check_scene_value(m,k,v);
  end loop;
 end loop;
 insert into mesa_private.active_scene(singleton,source,name,modules) values(true,d.id,d.name,d.modules)
 on conflict(singleton) do update set source=excluded.source,name=excluded.name,modules=excluded.modules;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;
