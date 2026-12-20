-- Preserve optional NET track colors in validated configuration and player projections.
-- Advantages may omit cost, but any special action must cost 0–3.
create or replace function mesa_private.check_track(item jsonb, advantages boolean default false)
returns void language plpgsql immutable set search_path='' as $$
declare a jsonb;
begin
 if item ? 'trackColor' and (jsonb_typeof(item->'trackColor') is distinct from 'string'
   or not coalesce(item->>'trackColor' ~ '^#[a-fA-F0-9]{6}$',false)) then raise invalid_parameter_value; end if;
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
      or ((not advantages or a ? 'cost') and (jsonb_typeof(a->'cost') is distinct from 'number' or a->>'cost' !~ '^[0-3]$'))
      or (a ? 'cost' and a ? 'icon' and (jsonb_typeof(a->'icon') <> 'string' or a->>'icon' !~ '^(gi[0-9]{1,5})?$'))
     then raise invalid_parameter_value; end if;
 end loop;
end $$;

create or replace function mesa_private.track_view(item jsonb, show_actions boolean, show_boxes boolean)
returns jsonb language sql immutable set search_path='' as $$
 select case when show_actions and jsonb_typeof(item->'abilities')='array' then
   jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end || case when jsonb_typeof(a->'icon')='string' and a->>'icon' ~ '^gi[0-9]{1,5}$' then jsonb_build_object('icon',a->>'icon') else '{}'::jsonb end || case when a ? 'cost' then jsonb_build_object('cost',case when jsonb_typeof(a->'cost')='number' then greatest(0,least(3,trunc((a->>'cost')::numeric))) else 0 end) else '{}'::jsonb end order by ord)
     from jsonb_array_elements(item->'abilities') with ordinality t(a,ord)),'[]'::jsonb))
   else '{}'::jsonb end ||
   case when show_boxes and item ? 'specialBreath'
     then jsonb_build_object('specialBreath',mesa_private.special_breath_positions(item))
     else '{}'::jsonb end ||
   case when show_boxes and jsonb_typeof(item->'trackColor')='string' and item->>'trackColor' ~ '^#[a-fA-F0-9]{6}$'
     then jsonb_build_object('trackColor',item->>'trackColor') else '{}'::jsonb end
$$;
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
  perform mesa_private.check_track(n,n->>'type'='ice');
  if n ? 'controls' then
    if jsonb_typeof(n->'controls')<>'array' or jsonb_array_length(n->'controls')>40 then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(n->'controls') c where
     jsonb_typeof(c->'id') is distinct from 'string' or (c->>'id')::uuid::text<>c->>'id'
     or jsonb_typeof(c->'label') is distinct from 'string' or length(c->>'label')>80
     or jsonb_typeof(c->'max') is distinct from 'number' or (c->>'max')!~'^[1-9][0-9]?$'
     or c-array['id','label','max','specialBreath','abilities','trackColor']<>'{}'::jsonb)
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
