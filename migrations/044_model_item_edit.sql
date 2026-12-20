begin;

-- Reuse the scene validator without creating any scene records.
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
  if m ? 'abilities' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'abilities')<>'array' then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(m->'abilities') a where jsonb_typeof(a->'name') is distinct from 'string'
      or jsonb_typeof(a->'effect') is distinct from 'string' or (a ? 'color' and (jsonb_typeof(a->'color') is distinct from 'string' or not coalesce(a->>'color' ~ '^#[a-fA-F0-9]{6}$',false))) or length(a->>'name')>160 or length(a->>'effect')>20000)
      then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  if m ? 'specialBreath' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'specialBreath') is distinct from 'array' then raise invalid_parameter_value; end if;
    if jsonb_array_length(m->'specialBreath') <> jsonb_array_length(mesa_private.special_breath_positions(m)) then raise invalid_parameter_value; end if;
  end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
end $function$;
revoke all on function mesa_private.validate_scene_modules(jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_scene(p_id uuid, p_version integer, p_name text, p_notes text, p_modules jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d mesa_private.scene_drafts;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 perform mesa_private.validate_scene_modules(p_modules);
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $function$;

CREATE OR REPLACE FUNCTION public.models(p_action text DEFAULT 'list'::text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare model jsonb:=p_data->'item'; 
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege;end if;
 if p_action='add' then
  if jsonb_typeof(model) is distinct from 'object' or length(model::text)>2000000 or model->>'kind'='companion' then raise invalid_parameter_value;end if;
  perform mesa_private.validate_scene_modules(jsonb_build_array(model));
  insert into mesa_private.templates(id,name,item,folder,tags) values((p_data->>'id')::uuid,p_data->>'name',model,coalesce(p_data->>'folder',''),coalesce(p_data->>'tags','')) on conflict do nothing;
 elsif p_action='use' then
  update mesa_private.templates set used=now() where id=(p_data->>'id')::uuid;
 elsif p_action='edit_item' then
  if jsonb_typeof(model) is distinct from 'object' or length(model::text)>2000000 or model->>'kind'='companion' then raise invalid_parameter_value;end if;
  perform mesa_private.validate_scene_modules(jsonb_build_array(model));
  -- Replace only the saved template, retaining metadata, identity and optimistic locking.
  update mesa_private.templates set item=model,version=version+1
   where id=(p_data->>'id')::uuid and version=(p_data->>'version')::int
     and item->>'kind'=model->>'kind' and item->>'id'=model->>'id'
     and (item->>'fragment') is not distinct from (model->>'fragment');
  if not found then raise exception 'Modelo alterado em outra janela.' using errcode='40001';end if;
 elsif p_action='edit' then
  if p_data ? 'identity' then
   if jsonb_typeof(p_data->'identity') is distinct from 'object' or coalesce(p_data->'identity'->>'icon','') !~ '^(gi[0-9]{1,5})?$' or coalesce(p_data->'identity'->>'color','') !~ '^(#[0-9a-fA-F]{6})?$' then raise invalid_parameter_value; end if;
  end if;
  update mesa_private.templates set item=case when p_data ? 'identity' then (item - 'icon' - 'color') || jsonb_strip_nulls(jsonb_build_object('icon',nullif(p_data->'identity'->>'icon',''),'color',nullif(p_data->'identity'->>'color',''))) else item end,version=version+1,name=p_data->>'name',folder=p_data->>'folder',tags=p_data->>'tags',favorite=(p_data->>'favorite')::boolean,archived=(p_data->>'archived')::boolean
   where id=(p_data->>'id')::uuid and version=(p_data->>'version')::int;
  if not found then raise exception 'Modelo alterado em outra janela.' using errcode='40001';end if;
 elsif p_action is distinct from 'list' then raise invalid_parameter_value;end if;
 return coalesce((select jsonb_agg(t order by favorite desc,used desc nulls last,name) from mesa_private.templates t),'[]');
end $function$
;

commit;
