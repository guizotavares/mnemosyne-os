-- Only on a test project. All fixture writes are rolled back.
begin;
do $test$
declare
 action jsonb:='{"name":"Pulso","effect":"Alerta","cost":3,"icon":"gi2","color":"#ffc247"}';
 common jsonb:='{"name":"Trilha","visible":true,"hidden":[],"allow":{}}';
 track jsonb; chase jsonb; counter jsonb; ice jsonb; net jsonb; items jsonb; view_data jsonb;
 rev integer; model jsonb; model_id uuid:=gen_random_uuid(); director_id uuid; draft_id uuid:=gen_random_uuid();
begin
 track:=jsonb_build_object('abilities',jsonb_build_array(action),'specialBreath','[2,4]'::jsonb);
 counter:=common||track||'{"kind":"counter","capacity":4,"down":false,"color":"#55dbc9","initial":{"count":1}}'::jsonb||jsonb_build_object('id',gen_random_uuid());
 chase:=common||track||'{"kind":"chase","goal":8,"initial":{"speed":1,"progress":2}}'::jsonb||jsonb_build_object('id',gen_random_uuid());
 ice:=track||'{"trackColor":"#112233"}'::jsonb||'{"type":"ice","name":"ICE","visible":true,"health":4,"color":"#ff6077","x":0,"y":0}'::jsonb||
   jsonb_build_object('id',gen_random_uuid(),'controls',jsonb_build_array(track||jsonb_build_object('id',gen_random_uuid(),'label','Trava','max',4,'trackColor','#445566')));
 net:=common||'{"kind":"net","initial":{"trace":0},"runners":[],"edges":[]}'::jsonb||
   jsonb_build_object('id',gen_random_uuid(),'nodes',jsonb_build_array(ice));
 items:=jsonb_build_array(counter,chase,net);
 perform mesa_private.validate_scene_modules(items);
 view_data:=mesa_private.scene_view('Teste',items,false,null,false)->'modules';
 if not coalesce((view_data->0 @> track) and (view_data->1 @> track) and (view_data#>'{2,nodes,0}' @> track)
    and (view_data#>'{2,nodes,0,controls,0}' @> track),false) then raise exception 'Missing actions or special boxes'; end if;
 if view_data#>>'{2,nodes,0,trackColor}' is distinct from '#112233'
    or view_data#>>'{2,nodes,0,controls,0,trackColor}' is distinct from '#445566' then raise exception 'Player colors not projected'; end if;
 perform mesa_private.validate_scene_modules(jsonb_set(items,'{2,nodes,0,abilities}',jsonb_build_array(action,action-'cost')));
 begin
   perform mesa_private.validate_scene_modules(jsonb_set(items,'{2,nodes,0,abilities,0,cost}','4'));
   raise exception 'ICE accepted excessive action cost';
 exception when invalid_parameter_value then null; end;
 begin
   perform mesa_private.validate_scene_modules(jsonb_set(items,'{2,nodes,0,controls,0,trackColor}','"bad"'));
   raise exception 'Accepted invalid counter color';
 exception when invalid_parameter_value then null; end;
 begin
   perform mesa_private.validate_scene_modules(jsonb_set(items,'{2,nodes,0,trackColor}','null'));
   raise exception 'Accepted null ICE color';
 exception when invalid_parameter_value then null; end;
 view_data:=mesa_private.scene_view('Privado',jsonb_build_array(
   counter||'{"hidden":["ability","count"]}',chase||'{"hidden":["progress"]}',net||'{"hidden":["ability"]}'),false,null,false)->'modules';
 if view_data->0 ?| array['abilities','specialBreath'] or view_data->1 ? 'specialBreath'
    or not (view_data->1 ? 'abilities') or (view_data->2)::text like '%Pulso%' then raise exception 'Broken visibility'; end if;
 begin
   perform mesa_private.validate_scene_modules(jsonb_set(items,'{2,nodes,0,controls,0,specialBreath}','[5]'));
   raise exception 'Accepted out-of-bounds position';
 exception when invalid_parameter_value then null; end;
 begin
   perform mesa_private.validate_scene_modules(jsonb_set(items,'{1,abilities,0,cost}','4'));
   raise exception 'Accepted excessive cost';
 exception when invalid_parameter_value then null; end;
 select user_id into strict director_id from mesa_private.memberships where active and role='director' limit 1;
 perform set_config('request.jwt.claim.sub',director_id::text,true);
 perform set_config('role','authenticated',true);
 model:=common||'{"kind":"enemy","fragment":"ability","capacity":1,"initial":{"breath":0,"status":""}}'::jsonb||
   jsonb_build_object('id',gen_random_uuid(),'abilities',jsonb_build_array(action));
 perform public.models('add',jsonb_build_object('id',model_id,'item',model,'name','Pulso'));
 if not exists(select from jsonb_array_elements(public.models('use',jsonb_build_object('id',model_id))) t
    where t->>'id'=model_id::text and t->'item'=model) then raise exception 'Library mismatch'; end if;
 perform public.save_scene(draft_id,0,'Teste','',items);
 reset role;
 if (select modules from mesa_private.scene_drafts where id=draft_id) is distinct from items then raise exception 'Draft mismatch'; end if;
 perform public.publish_scene(draft_id,1,(select seq from public.scene_signal where singleton));
 select revision into rev from public.scene_signal where singleton;
 perform public.set_node_control(rev,(net->>'id')::uuid,(ice->>'id')::uuid,1,ice#>>'{controls,0,id}',4);
 begin
   perform public.edit_live_module(rev,(net->>'id')::uuid,jsonb_set(jsonb_set(net,'{nodes,0,controls,0,max}','3'),'{nodes,0,controls,0,specialBreath}','[2]'));
   raise exception 'Allowed shrink below live mark';
 exception when invalid_parameter_value then null; end;
 perform public.edit_live_module(rev,(net->>'id')::uuid,
   jsonb_set(jsonb_set(net,'{nodes,0,controls,0,abilities,0,cost}','1'),'{nodes,0,controls,0,trackColor}','"#aabbcc"') #- '{nodes,0,trackColor}');

 select mesa_private.scene_view('Teste',modules,true,null,true) into view_data from mesa_private.active_scene where singleton;
 if view_data#>>'{modules,2,nodes,0,controls,0,abilities,0,cost}' is distinct from '1'
    or (view_data#>'{modules,2,nodes,0,marks}')->>(ice#>>'{controls,0,id}') is distinct from '4' then
    raise exception 'Live edit lost actions or progress';
 end if;
 if (view_data#>'{modules,2,nodes,0}') ? 'trackColor'
    or view_data#>>'{modules,2,nodes,0,controls,0,trackColor}' is distinct from '#aabbcc' then
   raise exception 'Live color reset or update failed';
 end if;
 select modules into items from mesa_private.scene_drafts where id=draft_id;
 if (items#>'{2,nodes,0}') ? 'trackColor'
    or items#>>'{2,nodes,0,controls,0,trackColor}' is distinct from '#aabbcc' then
   raise exception 'Draft color update failed';
 end if;
end $test$;
select 'track actions ok' as result;
rollback;
