-- Episode records can be removed from the UI without mutating official rolls/tests.
-- Nullable for compatibility with prior campaign backups.
alter table mesa_private.episodes add column if not exists deleted_at timestamptz;

create or replace function public.session_action(p_action text,p_id uuid,p_data jsonb default '{}') returns void
language plpgsql security definer set search_path='' as $$
declare m mesa_private.memberships; ids uuid[]; t mesa_private.tests;
begin
 select * into m from mesa_private.memberships where user_id=auth.uid() and active for share;
 if not found or p_id is null or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text)>60000 then raise insufficient_privilege;end if;
 if p_action='plan' then
  delete from mesa_private.roll_plan where actor=m.user_id and created<now()-interval '2 days';
  if p_data->>'test' is not null and not exists(select from mesa_private.entries e join mesa_private.tests s on s.id=e.test_id
    where e.test_id=(p_data->>'test')::uuid and e.character_id=m.character_id and (s.ended is null and e.roll_id is null or exists(select from mesa_private.roll_receipts where actor=m.user_id and request=p_id)))
   then raise exception 'Participação indisponível.' using errcode='22023';end if;
  insert into mesa_private.roll_plan(actor,request,test_id,label) values(m.user_id,p_id,(p_data->>'test')::uuid,p_data->>'label') on conflict do nothing;
  if not exists(select from mesa_private.roll_plan where actor=m.user_id and request=p_id and test_id is not distinct from (p_data->>'test')::uuid and label is not distinct from p_data->>'label')
  then raise invalid_parameter_value;end if;
  return;
 elsif p_action='complete' then
  perform from mesa_private.tests where id=p_id and ended is null for share;
  if not found then raise invalid_parameter_value;end if;
  update mesa_private.entries e set completed=true where test_id=p_id and character_id=m.character_id and roll_id is not null
   and (select r.result#>>'{roll,phase}' from public.roll_events r where r.roll_id=e.roll_id order by version desc limit 1)<>'choose-loss';
  if not found then raise invalid_parameter_value;end if;
 elsif m.role<>'director' then raise insufficient_privilege;
 elsif p_action in ('test','episode') then
  select array_agg(distinct x::uuid) into ids from jsonb_array_elements_text(p_data->'people') x;
  if coalesce(cardinality(ids),0)>200 or exists(select from unnest(ids) i where not exists(select from public.characters c where c.id=i and archived_at is null)) then raise invalid_parameter_value;end if;
  if p_action='episode' then
   insert into mesa_private.episodes(id,number,name,participants) values(p_id,(p_data->>'number')::integer,coalesce(p_data->>'name',''),coalesce(ids,'{}')) on conflict(id) do nothing;
  else
   if ids is null or length(coalesce(p_data->>'difficulty',''))>50 or coalesce(p_data->>'skill','')!~'^(stat[0-4][1-4])?$' or coalesce(p_data->>'attr','')!~'^[0-4]?$' then raise invalid_parameter_value;end if;
   insert into mesa_private.tests(id,name,description,suggestion,episode_id)
   values(p_id,trim(p_data->>'name'),p_data->>'description',jsonb_build_object('difficulty',p_data->>'difficulty','skill',p_data->>'skill','attr',p_data->>'attr'),(select id from mesa_private.episodes where ended is null))
   on conflict(id) do nothing returning * into t;
   if found then insert into mesa_private.entries(test_id,character_id) select p_id,unnest(ids);end if;
  end if;
 elsif p_action in ('end','cancel') then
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
end $$;

create or replace function public.session_view(p_archive boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare m mesa_private.memberships;
begin
 select * into m from mesa_private.memberships where user_id=auth.uid() and active;
 if not found then raise insufficient_privilege;end if;
 return jsonb_build_object('episodes',coalesce((select jsonb_agg(case when m.role='director' then to_jsonb(s) else to_jsonb(s)-'notes' end order by started desc) from mesa_private.episodes s where s.deleted_at is null),'[]'),
 'tests',coalesce((select jsonb_agg(to_jsonb(t)||jsonb_build_object('entries',(select jsonb_agg(jsonb_build_object('id',e.character_id,'completed',e.completed,'event',
 (select to_jsonb(r) from public.roll_events r where r.roll_id=e.roll_id order by r.version desc limit 1)) order by e.character_id)
 from mesa_private.entries e where e.test_id=t.id)) order by t.started desc)
 from mesa_private.tests t where (p_archive or t.ended is null) and (m.role='director' or exists(select from mesa_private.entries where test_id=t.id and character_id=m.character_id))),'[]'));
end $$;
revoke all on function public.session_view(boolean),public.session_action(text,uuid,jsonb) from public,anon;
grant execute on function public.session_view(boolean),public.session_action(text,uuid,jsonb) to authenticated;
