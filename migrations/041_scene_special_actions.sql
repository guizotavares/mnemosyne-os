begin;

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
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end || case when jsonb_typeof(a->'icon')='string' and a->>'icon' ~ '^gi[0-9]{1,5}$' then jsonb_build_object('icon',a->>'icon') else '{}'::jsonb end || case when a ? 'cost' then jsonb_build_object('cost',case when jsonb_typeof(a->'cost')='number' then greatest(0,least(12,trunc((a->>'cost')::numeric))) else 0 end) else '{}'::jsonb end order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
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

commit;
