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
 'attack',case when n->>'type'='ice' then n->'attack' end,
 'breath',case when n->>'type'='ice' then n->'breath' end,
 'status',status,'version',version,'access',case when n->>'type'='entry' then 'entry' when opened then 'hacked'
 when id in (select id from reachable) then 'available' else 'locked' end) order by ord) from nodes),'[]'),
 'edges',coalesce((select jsonb_agg(jsonb_build_object('id',e->'id','source',a,'target',b,'color',e->'color','label',e->'label') order by ord) from links),'[]'))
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
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m ? 'abilities' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'abilities')<>'array' then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(m->'abilities') a where jsonb_typeof(a->'name') is distinct from 'string'
      or jsonb_typeof(a->'effect') is distinct from 'string' or length(a->>'name')>160 or length(a->>'effect')>20000)
      then raise invalid_parameter_value;end if;
  end if;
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
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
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
