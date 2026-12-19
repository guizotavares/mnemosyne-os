CREATE OR REPLACE FUNCTION public.models(p_action text DEFAULT 'list'::text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare model jsonb:=p_data->'item'; token uuid:=gen_random_uuid();
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege;end if;
 if p_action='add' then
  if jsonb_typeof(model) is distinct from 'object' or length(model::text)>2000000 or model->>'kind'='companion' then raise invalid_parameter_value;end if;
  -- Use the same validation as a draft in this transaction. Never publish it.
  perform public.save_scene(token,0,'Modelo','',jsonb_build_array(model));
  delete from mesa_private.scene_drafts where id=token;
  insert into mesa_private.templates(id,name,item,folder,tags) values((p_data->>'id')::uuid,p_data->>'name',model,coalesce(p_data->>'folder',''),coalesce(p_data->>'tags','')) on conflict do nothing;
 elsif p_action='use' then
  update mesa_private.templates set used=now() where id=(p_data->>'id')::uuid;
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
