-- Reuse the existing one-based specialBreath array for every configurable track.
create or replace function mesa_private.track_limit(item jsonb)
returns integer language sql immutable set search_path='' as $$
 select case when item->>'kind'='chase' then (item->>'goal')::int
   when item ? 'capacity' then (item->>'capacity')::int
   when item ? 'type' then coalesce((item->>'health')::int,
     case when item->>'breath' ~ '^[1-9][0-9]?$' then (item->>'breath')::int end,0)
   else (item->>'max')::int end
$$;

CREATE OR REPLACE FUNCTION mesa_private.special_breath_positions(m jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(n order by n), '[]'::jsonb)
 from (
   select distinct trunc(n) as n
   from (
     select case when jsonb_typeof(v)='number' then (v#>>'{}')::numeric end as n
     from jsonb_array_elements(case when jsonb_typeof(m->'specialBreath')='array' then m->'specialBreath' else '[]'::jsonb end) t(v)
   ) positions
   where n >= 1 and n <= mesa_private.track_limit(m) and n = trunc(n)
 ) valid
$function$;

create or replace function mesa_private.check_track(item jsonb, advantages boolean default false)
returns void language plpgsql immutable set search_path='' as $$
declare a jsonb;
begin
 if item ? 'specialBreath' then
   if jsonb_typeof(item->'specialBreath') <> 'array' then raise invalid_parameter_value; end if;
   if jsonb_array_length(item->'specialBreath') <> jsonb_array_length(mesa_private.special_breath_positions(item))
     then raise invalid_parameter_value; end if;
 end if;
 if not item ? 'abilities' then return; end if;
 if jsonb_typeof(item->'abilities') <> 'array' then raise invalid_parameter_value; end if;
 for a in select value from jsonb_array_elements(item->'abilities') loop
   if jsonb_typeof(a->'name') is distinct from 'string' or length(a->>'name')>160
      or jsonb_typeof(a->'effect') is distinct from 'string' or length(a->>'effect')>20000
      or (a ? 'color' and (jsonb_typeof(a->'color') <> 'string' or a->>'color' !~ '^#[a-fA-F0-9]{6}$'))
      or (not advantages and (jsonb_typeof(a->'cost') is distinct from 'number' or a->>'cost' !~ '^[0-3]$'
          or (a ? 'icon' and (jsonb_typeof(a->'icon') <> 'string' or a->>'icon' !~ '^(gi[0-9]{1,5})?$'))))
     then raise invalid_parameter_value; end if;
 end loop;
end $$;

-- Whitelist public fields, including for old templates with out-of-range costs.
create or replace function mesa_private.track_view(item jsonb, show_actions boolean, show_boxes boolean)
returns jsonb language sql immutable set search_path='' as $$
 select case when show_actions and jsonb_typeof(item->'abilities')='array' then
   jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end || case when jsonb_typeof(a->'icon')='string' and a->>'icon' ~ '^gi[0-9]{1,5}$' then jsonb_build_object('icon',a->>'icon') else '{}'::jsonb end || case when a ? 'cost' then jsonb_build_object('cost',case when jsonb_typeof(a->'cost')='number' then greatest(0,least(3,trunc((a->>'cost')::numeric))) else 0 end) else '{}'::jsonb end order by ord)
     from jsonb_array_elements(item->'abilities') with ordinality t(a,ord)),'[]'::jsonb))
   else '{}'::jsonb end ||
   case when show_boxes and item ? 'specialBreath'
     then jsonb_build_object('specialBreath',mesa_private.special_breath_positions(item))
     else '{}'::jsonb end
$$;
revoke all on function mesa_private.track_limit(jsonb), mesa_private.check_track(jsonb,boolean),
 mesa_private.track_view(jsonb,boolean,boolean) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION mesa_private.check_network(m jsonb)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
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
  if n ? 'icon' and (jsonb_typeof(n->'icon')<>'string' or n->>'icon' !~ '^(gi[0-9]{1,5})?$') then raise invalid_parameter_value;end if;
  if n ? 'annotations' and (jsonb_typeof(n->'annotations')<>'string' or length(n->>'annotations')>8100) then raise invalid_parameter_value;end if;
  foreach k in array array['width','height','health'] loop
   if n ? k and (jsonb_typeof(n->k)<>'number' or (n->>k)!~'^[0-9]{1,4}$' or (n->>k)::int not between
     (case k when 'width' then 180 when 'height' then 120 else 1 end) and (case when k='health' then 99 else 1200 end))
   then raise invalid_parameter_value;end if;
  end loop;
  perform mesa_private.check_track(n);
  if n ? 'controls' then
    if jsonb_typeof(n->'controls')<>'array' or jsonb_array_length(n->'controls')>40 then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(n->'controls') c where
     jsonb_typeof(c->'id') is distinct from 'string' or (c->>'id')::uuid::text<>c->>'id'
     or jsonb_typeof(c->'label') is distinct from 'string' or length(c->>'label')>80
     or jsonb_typeof(c->'max') is distinct from 'number' or (c->>'max')!~'^[1-9][0-9]?$'
     or c-array['id','label','max','specialBreath','abilities']<>'{}'::jsonb)
    or (select count(distinct c->>'id') from jsonb_array_elements(n->'controls') c)<>jsonb_array_length(n->'controls')
    then raise invalid_parameter_value;end if;
    perform mesa_private.check_track(c) from jsonb_array_elements(n->'controls') c;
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
end $function$;

CREATE OR REPLACE FUNCTION mesa_private.validate_scene_modules(p_modules jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare m jsonb; k text; ids uuid[]:='{}'; mid uuid;
begin
 if jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value; end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m ? 'color' and (jsonb_typeof(m->'color') is distinct from 'string'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false)) then raise invalid_parameter_value;end if;
  if m->>'kind'='counter' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]?$'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false) or jsonb_typeof(m->'down') is distinct from 'boolean') then raise invalid_parameter_value;end if;
  if m ? 'countLabel' and (m->>'kind'<>'counter' or jsonb_typeof(m->'countLabel') is distinct from 'string' or length(m->>'countLabel')>160) then raise invalid_parameter_value; end if;
  if m->>'kind'='image' and not coalesce(mesa_private.check_sheet('portrait',m->'image') and length(m->>'image')>10,false) then raise invalid_parameter_value;end if;
  if m->>'kind' in ('npc','enemy') and m ? 'image' and not coalesce(mesa_private.check_sheet('portrait',m->'image'),false) then raise invalid_parameter_value;end if;
  if m->>'kind'='npc' then
    if m->'capacity' is distinct from '3'::jsonb or jsonb_typeof(m->'traits') is distinct from 'object'
    or (m->'traits')-array['stat0','stat1','stat2','stat3','stat4'] <> '{}'::jsonb
    or exists(select from generate_series(0,4) i where not coalesce(mesa_private.check_sheet('_stat'||i,m->'traits'->('stat'||i)),false))
    then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='companion' and (m->>'owner' is null or jsonb_typeof(m->'ref') is distinct from 'string'
     or not (m->>'ref' ~ '^companion:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) then raise invalid_parameter_value;end if;
  if m->>'owner' is not null and (m->>'kind' not in ('companion','chase') or (m->>'owner')::uuid::text<>m->>'owner') then raise invalid_parameter_value;end if;

  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  if m ?| array['abilities','specialBreath'] then
    if m->>'kind' not in ('enemy','counter','chase') then raise invalid_parameter_value; end if;
    perform mesa_private.check_track(m,m->>'kind'='enemy');
  end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
end $function$;

CREATE OR REPLACE FUNCTION mesa_private.network_view(m jsonb, admin boolean, actor uuid, keep_live boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
 'id',id,'icon',n->'icon','name',n->'name','type',n->'type','visible',visible,'color',n->'color','x',n->'x','y',n->'y',
 'defense',n->'defense','description',n->'description','effect',n->'effect',
 'attack',case when n->>'type'='ice' then n->'attack' end,
 'breath',case when n->>'type'='ice' then n->'breath' end,
 'annotations',n->'annotations','width',n->'width','height',n->'height','health',n->'health',
 'controls',(select jsonb_agg(jsonb_build_object('id',c->'id','max',c->'max','label',c->'label') ||
     mesa_private.track_view(c,admin or mesa_private.scene_shows(m,'ability'),true) order by i)
     from jsonb_array_elements(n->'controls') with ordinality t(c,i)),'override',access_mode,
 'marks', (select jsonb_object_agg(k,v) from jsonb_each(marks) m(k,v) where
    (n->>'type'='ice' and k in ('health','alert')) or exists(select from jsonb_array_elements(n->'controls') c where c->>'id'=k)),
 'status',status,'version',version,'access',case when n->>'type'='entry' then 'entry' when opened then 'hacked'
 when access_mode is not null then access_mode when id in (select id from reachable) then 'available' else 'locked' end) ||
   case when n->>'type'='ice' then mesa_private.track_view(n,admin or mesa_private.scene_shows(m,'ability'),true)
   else '{}'::jsonb end order by ord) from nodes),'[]'),
 'edges',coalesce((select jsonb_agg(jsonb_build_object('id',e->'id','source',a,'target',b,'color',e->'color','label',e->'label') order by ord) from links),'[]'))
$function$;

CREATE OR REPLACE FUNCTION mesa_private.scene_view(p_name text, p_modules jsonb, p_director boolean, p_character uuid, p_keep boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  if m->>'kind' in ('enemy','chase','counter') then
    cfg:=cfg||mesa_private.track_view(m,p_director or mesa_private.scene_shows(m,'ability'),
      p_director or mesa_private.scene_shows(m,case m->>'kind' when 'enemy' then 'breath' when 'chase' then 'progress' else 'count' end));
  end if;
  if jsonb_typeof(m->'color')='string' and m->>'color' ~ '^#[a-fA-F0-9]{6}$' then
    cfg:=cfg||jsonb_build_object('color',m->>'color');
  end if;
  if m->>'kind'='counter' then
    cfg:=cfg||jsonb_build_object('down',m->'down');
    if (p_director or mesa_private.scene_shows(m,'count')) and m ? 'countLabel' then cfg:=cfg||jsonb_build_object('countLabel',m->'countLabel'); end if;
  end if;
  if m->>'kind'='image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind' in ('npc','enemy') and (p_director or mesa_private.scene_shows(m,'image')) and m ? 'image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $function$;

CREATE OR REPLACE FUNCTION public.edit_live_module(p_revision integer, p_module uuid, p_config jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare live mesa_private.active_scene; d mesa_private.scene_drafts; item jsonb; pos int; dp int; k text; v jsonb; next_draft jsonb; delta jsonb; removed text[];
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege; end if;
 perform from public.scene_signal where singleton and revision=p_revision for update;
 if not found then raise exception 'A cena mudou. Reabra o módulo.' using errcode='40001'; end if;
 select * into strict live from mesa_private.active_scene where singleton for update;
 select ord-1,m into strict pos,item from jsonb_array_elements(live.modules) with ordinality t(m,ord) where m->>'id'=p_module::text;
 if jsonb_typeof(p_config) is distinct from 'object' or p_config->'id' is distinct from item->'id' or p_config->'kind' is distinct from item->'kind' then raise invalid_parameter_value; end if;
 -- Linked identities remain immutable during configuration edits.
 foreach k in array array['owner','ref'] loop
 if p_config->k is distinct from item->k then raise exception 'Alteração estrutural indisponível durante a cena.' using errcode='22023'; end if;
 end loop;
 for k,v in select field,value from mesa_private.scene_states where module_id=p_module loop
 perform mesa_private.check_scene_value(p_config,k,v);
 end loop;
 select * into strict d from mesa_private.scene_drafts where id=live.source for update;
 select ord-1 into dp from jsonb_array_elements(d.modules) with ordinality t(m,ord) where m->>'id'=p_module::text and m->>'kind'=item->>'kind';
 select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into delta from jsonb_each(p_config) where item->key is distinct from value;
 select coalesce(array_agg(key),'{}'::text[]) into removed from jsonb_object_keys(item) key where not p_config ? key;
 next_draft:=d.modules;
 if dp is not null then next_draft:=jsonb_set(next_draft,array[dp::text],((next_draft->dp)-removed)||delta); end if;
 perform mesa_private.validate_scene_modules(jsonb_set(live.modules,array[pos::text],p_config));
 if dp is not null then perform public.save_scene(d.id,d.version,d.name,d.notes,next_draft); end if;
 if item->>'kind'='net' then
   -- A concurrent mark may have arrived since the editor opened.
   if exists (
     select from jsonb_array_elements(p_config->'nodes') n join mesa_private.network_state s
       on s.module_id=p_module and s.node_id=(n->>'id')::uuid
     where (n->>'type'='ice' and (s.marks->>'health')::int > mesa_private.track_limit(n))
        or exists (select from jsonb_array_elements(n->'controls') c
          where (s.marks->>(c->>'id'))::int > (c->>'max')::int)
   ) then raise exception 'A barra não pode ficar abaixo do valor atual.' using errcode='22023'; end if;
   delete from mesa_private.network_state s where s.module_id=p_module
     and not exists(select from jsonb_array_elements(p_config->'nodes') n where (n->>'id')::uuid=s.node_id);
   insert into mesa_private.network_state(module_id,node_id,status)
     select p_module,(n->>'id')::uuid,coalesce(n->>'status','')
     from jsonb_array_elements(p_config->'nodes') n
     where not exists(select from mesa_private.network_state s where s.module_id=p_module and s.node_id=(n->>'id')::uuid);
 end if;
 update mesa_private.active_scene set modules=jsonb_set(modules,array[pos::text],p_config) where singleton;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $function$;
