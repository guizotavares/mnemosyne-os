CREATE OR REPLACE FUNCTION public.scene_snapshot(p_preview uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a jsonb:=public.my_access(); admin boolean:=a->>'role'='director';
  live mesa_private.active_scene; draft mesa_private.scene_drafts; result jsonb;
  viewed jsonb; allowed text[];
begin
  if a is null then raise insufficient_privilege; end if;
  select * into live from mesa_private.active_scene;
  select jsonb_build_object('seq',seq,'revision',revision) into result from public.scene_signal;
  if p_preview is not null then
    if not admin then raise insufficient_privilege; end if;
    select * into strict draft from mesa_private.scene_drafts where id=p_preview;
    return result || jsonb_build_object('draftVersion',draft.version) ||
      mesa_private.scene_view(draft.name,draft.modules,false,null,live.source=p_preview);
  end if;
  if live.source is null then return result; end if;
  result := result || jsonb_build_object('sceneKey', md5(live.source::text));
  if admin then
    select * into strict draft from mesa_private.scene_drafts where id=live.source;
    result := result || jsonb_build_object('source',live.source,'draftVersion',draft.version,
      'unpublished',draft.name is distinct from live.name or draft.modules is distinct from live.modules);
  end if;
  viewed := mesa_private.scene_view(live.name,live.modules,admin,(a->>'character_id')::uuid,true);
  result := result || viewed || jsonb_build_object('layoutVersion',live.layout_version);
  if live.layout is not null then
    if admin then
      result := result || jsonb_build_object('layout',live.layout);
    else
      select coalesce(array_agg(m->>'id'),'{}'::text[]) into allowed from jsonb_array_elements(viewed->'modules') m;
      select allowed || coalesce(array_agg(k),'{}'::text[]) into allowed
        from jsonb_object_keys(live.layout->'dividers') k;
      result := result || jsonb_build_object('layout',
        jsonb_build_object('tree',mesa_private.scene_layout_visible(live.layout->'tree',allowed),
          'dividers',live.layout->'dividers',
          'dividerColors',coalesce(live.layout->'dividerColors','{}'::jsonb)));
    end if;
  end if;
  return result;
end
$function$
