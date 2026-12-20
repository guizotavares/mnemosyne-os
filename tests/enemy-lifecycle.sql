-- Run only on a test database with an active director and player.
-- All fixture writes are rolled back, including the active scene and signals.
do $test$
declare
 director_id uuid; player_id uuid;
 draft_id uuid := gen_random_uuid(); module_id uuid := gen_random_uuid(); model_id uuid := gen_random_uuid();
 m jsonb; d jsonb; snap jsonb; copy jsonb; rev int; seq_before bigint;
 adrenaline_before jsonb; adrenaline_after jsonb; active_before jsonb; signal_before jsonb;
begin
 select user_id into strict director_id from mesa_private.memberships where active and role='director' limit 1;
 select user_id into strict player_id from mesa_private.memberships where active and role<>'director' limit 1;
 select to_jsonb(a) into active_before from mesa_private.active_scene a where singleton;
 select to_jsonb(s) into signal_before from public.scene_signal s where singleton;
 begin
  perform set_config('request.jwt.claim.sub',director_id::text,true);
  select coalesce(jsonb_agg(to_jsonb(f) order by character_id,field),'[]') into adrenaline_before from public.sheet_fields f where field='adrenaline';
  m := jsonb_build_object('id',module_id,'kind','enemy','name','Fixture R04','visible',true,'hidden','[]'::jsonb,
   'allow','{}'::jsonb,'capacity',5,'initial','{"breath":0,"status":""}'::jsonb,
   'specialBreath','[2,4]'::jsonb,'abilities','[{"name":"Ataque","effect":"Efeito","cost":3}]'::jsonb);
  d := public.save_scene(draft_id,0,'Fixture R04','',jsonb_build_array(m));
  assert d->'modules'->0 = m, 'draft persistence';
  snap := public.scene_snapshot(draft_id);
  perform public.publish_scene(draft_id,(d->>'version')::int,(snap->>'seq')::bigint);
  snap := public.scene_snapshot();
  rev := (snap->>'revision')::int;
  seq_before := (snap->>'seq')::bigint;
  assert snap#>'{modules,0,specialBreath}' = '[2,4]'::jsonb;
  assert snap#>'{modules,0,states,breath,value}' = '0'::jsonb;
  perform public.change_scene_state(rev,module_id,'breath','4'::jsonb,(snap#>>'{modules,0,states,breath,version}')::int);
  snap := public.scene_snapshot();
  assert (snap->>'seq')::bigint > seq_before, 'sync signal';
  assert snap#>'{modules,0,states,breath,value}' = '4'::jsonb;
  copy := public.module_source(rev,module_id,true);
  assert copy#>'{initial,breath}' = '4'::jsonb;
  assert copy->'specialBreath' = '[2,4]'::jsonb;
  assert copy#>'{abilities,0,cost}' = '3'::jsonb;
  assert public.module_source(rev,module_id,false)#>'{initial,breath}' = '0'::jsonb;
  perform public.models('add',jsonb_build_object('id',model_id,'name','Fixture R04','item',m));
  assert (select item from mesa_private.templates where id=model_id) = m;
  begin
   perform public.edit_live_module(rev,module_id,jsonb_set(jsonb_set(m,'{capacity}','3'),'{specialBreath}','[2]'));
   raise exception 'capacity below damage was accepted';
  exception when invalid_parameter_value then null;
  end;
  m := jsonb_set(jsonb_set(m,'{capacity}','6'),'{specialBreath}','[2,4,6]');
  perform public.edit_live_module(rev,module_id,m);
  snap := public.scene_snapshot();
  rev := (snap->>'revision')::int;
  assert snap#>'{modules,0,states,breath,value}' = '4'::jsonb;
  assert snap#>'{modules,0,specialBreath}' = '[2,4,6]'::jsonb;
  assert (select modules->0 from mesa_private.scene_drafts where id=draft_id) = m;
  perform set_config('request.jwt.claim.sub',player_id::text,true);
  snap := public.scene_snapshot();
  assert snap#>'{modules,0,specialBreath}' = '[2,4,6]'::jsonb;
  assert snap#>'{modules,0,states,breath,value}' = '4'::jsonb;
  assert snap#>'{modules,0,states,breath,edit}' = 'false'::jsonb;
  perform set_config('request.jwt.claim.sub',director_id::text,true);
  perform public.edit_live_module(rev,module_id,jsonb_set(m,'{hidden}','["breath"]'));
  perform set_config('request.jwt.claim.sub',player_id::text,true);
  snap := public.scene_snapshot();
  assert not (snap#>'{modules,0}' ? 'specialBreath');
  assert not (snap#>'{modules,0,states}' ? 'breath');
  select coalesce(jsonb_agg(to_jsonb(f) order by character_id,field),'[]') into adrenaline_after from public.sheet_fields f where field='adrenaline';
  assert adrenaline_after = adrenaline_before, 'adrenaline must not change';
  raise exception using errcode='ZX001',message='fixture rollback';
 exception when sqlstate 'ZX001' then null;
 end;
 assert (select to_jsonb(a) from mesa_private.active_scene a where singleton) is not distinct from active_before;
 assert (select to_jsonb(s) from public.scene_signal s where singleton) is not distinct from signal_before;
 assert not exists(select from mesa_private.scene_drafts where id=draft_id);
 assert not exists(select from mesa_private.templates where id=model_id);
end
$test$;
select 'enemy lifecycle: rollback and all assertions passed' as result;
