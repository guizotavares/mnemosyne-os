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
