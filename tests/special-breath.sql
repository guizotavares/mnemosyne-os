-- Read-only assertions: no scene data or resource state is changed.
do $test$
declare
 m jsonb := '{"id":"11111111-1111-4111-8111-111111111111","kind":"enemy","name":"Fixture","visible":true,"hidden":[],"allow":{},"capacity":5,"initial":{"breath":2},"specialBreath":[2,4]}'::jsonb;
 v jsonb;
begin
 assert mesa_private.special_breath_positions(m) = '[2,4]'::jsonb;
 assert mesa_private.special_breath_positions(m - 'specialBreath') = '[]'::jsonb;
 assert mesa_private.special_breath_positions(jsonb_set(m,'{specialBreath}','[4,2,2,6,-1,1.5,"3",null,0]'::jsonb)) = '[2,4]'::jsonb;
 assert mesa_private.special_breath_positions(jsonb_set(m,'{specialBreath}','{}'::jsonb)) = '[]'::jsonb;
 assert mesa_private.special_breath_positions(jsonb_set(m,'{capacity}','3'::jsonb)) = '[2]'::jsonb;
 v := mesa_private.scene_view('Fixture',jsonb_build_array(m),true,null,false)->'modules'->0;
 assert v->'specialBreath' = '[2,4]'::jsonb;
 assert v->'states'->'breath'->'value' = '2'::jsonb;
 v := mesa_private.scene_view('Fixture',jsonb_build_array(m),false,null,false)->'modules'->0;
 assert v->'specialBreath' = '[2,4]'::jsonb;
 assert v->'states'->'breath'->'edit' = 'false'::jsonb;
 v := mesa_private.scene_view('Fixture',jsonb_build_array(jsonb_set(m,'{hidden}','["breath"]'::jsonb)),false,null,false)->'modules'->0;
 assert not (v ? 'specialBreath');
 assert not (v->'states' ? 'breath');
 v := mesa_private.scene_view('Fixture',jsonb_build_array(jsonb_set(m,'{hidden}','["ability"]'::jsonb)),false,null,false)->'modules'->0;
 assert v->'specialBreath' = '[2,4]'::jsonb;
 v := mesa_private.scene_view('Fixture',jsonb_build_array(m - 'specialBreath'),false,null,false)->'modules'->0;
 assert not (v ? 'specialBreath');
 assert v->'states'->'breath'->'value' = '2'::jsonb;
end
$test$;
select 'special breath: 14 assertions passed' as result;
