CREATE OR REPLACE FUNCTION public.session_action(p_action text, p_id uuid, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m mesa_private.memberships; ids uuid[]; t mesa_private.tests;
begin
 select * into m from mesa_private.memberships where user_id=auth.uid() and active for share;
 if not found or p_id is null or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>60000 then raise insufficient_privilege;end if;
 if p_action='plan' then
  delete from mesa_private.roll_plan where actor=m.user_id and created<now()-interval '2 days';
  if p_data->>'test' is not null and not exists(select from mesa_private.entries e join mesa_private.tests s on s.id=e.test_id
    where e.test_id=(p_data->>'test')::uuid and e.character_id=m.character_id and (s.ended is null and not e.completed
      and e.roll_id is not distinct from (p_data->>'replaces')::uuid
      and coalesce(e.edit_until,s.join_until,s.started+interval '30 seconds')>clock_timestamp() or exists(select from mesa_private.roll_receipts where actor=m.user_id and request=p_id)))
   then raise exception 'Participação indisponível.' using errcode='22023';end if;
  insert into mesa_private.roll_plan(actor,request,test_id,label,replaces) values(m.user_id,p_id,(p_data->>'test')::uuid,p_data->>'label',(p_data->>'replaces')::uuid) on conflict do nothing;
  if not exists(select from mesa_private.roll_plan where actor=m.user_id and request=p_id and test_id is not distinct from (p_data->>'test')::uuid and label is not distinct from p_data->>'label' and replaces is not distinct from (p_data->>'replaces')::uuid)
  then raise invalid_parameter_value;end if;
  return;
 elsif p_action='complete' then
  perform from mesa_private.tests where id=p_id and ended is null for share;
  if not found then raise invalid_parameter_value;end if;
  update mesa_private.entries e set completed=true where test_id=p_id and character_id=m.character_id and roll_id is not null
   and (select r.result#>>'{roll,phase}' from public.roll_events r where r.roll_id=e.roll_id order by version desc limit 1)<>'choose-loss';
  if not found then raise invalid_parameter_value;end if;
 elsif m.role<>'director' then raise insufficient_privilege;
 elsif p_action in ('pressure','adrenaline') then
  -- Only the Director can reach this branch. One change, one signal, no sheet edits.
  if jsonb_typeof(p_data->'value') is distinct from 'number'
     or (p_data->>'value') !~ '^(0|[1-9]|1[012])$'
     or jsonb_typeof(p_data->'revision') is distinct from 'number'
     or (p_data->>'revision') !~ '^[0-9]{1,18}$' then
   raise invalid_parameter_value;
  end if;
  if p_action='adrenaline' then
  update mesa_private.director_resources
     set adrenaline=(p_data->>'value')::smallint,
         adrenaline_revision=adrenaline_revision+1
   where singleton and adrenaline_revision=(p_data->>'revision')::bigint
     and adrenaline<>(p_data->>'value')::smallint;
  else
  update public.session_signal
     set pressure=(p_data->>'value')::smallint,
         pressure_revision=pressure_revision+1
   where singleton and pressure_revision=(p_data->>'revision')::bigint
     and abs(pressure-(p_data->>'value')::smallint)=1;
  end if;
  if not found then
   raise exception 'O recurso mudou. Confira o nível atual.' using errcode='40001';
  end if;
 elsif p_action in ('test','episode') then
  select array_agg(distinct x::uuid) into ids from jsonb_array_elements_text(p_data->'people') x;
  if coalesce(cardinality(ids),0)>200 or exists(select from unnest(ids) i where not exists(select from public.characters c where c.id=i and archived_at is null)) then raise invalid_parameter_value;end if;
  if p_action='episode' then
   insert into mesa_private.episodes(id,number,name,participants) values(p_id,(p_data->>'number')::integer,coalesce(p_data->>'name',''),coalesce(ids,'{}')) on conflict(id) do nothing;
  else
   if ids is null or length(coalesce(p_data->>'difficulty',''))>50 or coalesce(p_data->>'skill','')!~'^(stat[0-4][1-4])?$' or coalesce(p_data->>'attr','')!~'^[0-4]?$' then raise invalid_parameter_value;end if;
   insert into mesa_private.tests(id,name,description,suggestion,episode_id,join_until)
   values(p_id,coalesce(nullif(trim(p_data->>'name'),''),'Teste coletivo'),p_data->>'description',jsonb_build_object('difficulty',p_data->>'difficulty','skill',p_data->>'skill','attr',p_data->>'attr'),(select id from mesa_private.episodes where ended is null),clock_timestamp()+interval '30 seconds')
   on conflict(id) do nothing returning * into t;
   if found then insert into mesa_private.entries(test_id,character_id) select p_id,unnest(ids);end if;
  end if;
 elsif p_action='extend' then
  update mesa_private.tests s set join_until=join_until+interval '15 seconds'
   where id=p_id and ended is null and join_until>clock_timestamp()
   and exists(select from mesa_private.entries e where e.test_id=p_id and e.roll_id is null and not e.completed);
  if not found then raise invalid_parameter_value;end if;
 elsif p_action in ('end','cancel') then
  perform mesa_private.close_due_tests();
  update mesa_private.tests set ended=now(),cancelled=p_action='cancel' where id=p_id and ended is null;
 elsif p_action='finish' then
  update mesa_private.episodes set ended=now(),notes=coalesce(p_data->>'notes','') where id=p_id and ended is null;
 elsif p_action='delete_episode' then
  -- Logical deletion preserves immutable roll/test references and private backup data.
  update mesa_private.episodes set deleted_at=coalesce(deleted_at,now()) where id=p_id and ended is not null;
  if not found then raise invalid_parameter_value;end if;
 elsif p_action='resume' then
  update mesa_private.episodes set ended=null where id=p_id and ended is not null and deleted_at is null;
  if not found then raise invalid_parameter_value;end if;
 else raise invalid_parameter_value;end if;
 update public.session_signal set seq=seq+1 where singleton=true;
end $function$;

