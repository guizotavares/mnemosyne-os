-- Phase 2: simplify collective-test creation.
-- Participants are snapshotted from currently linked, non-archived player memberships.
-- Episode creation keeps its existing explicit participant selection.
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
   and (select r.result#>>'{roll,phase}' from public.roll_events r where r.roll_id=e.roll_id order by r.version desc limit 1)<>'choose-loss';
  if not found then raise invalid_parameter_value;end if;
 elsif m.role<>'director' then raise insufficient_privilege;
 elsif p_action in ('test','episode') then
  if p_action='episode' then
   select array_agg(distinct x::uuid) into ids from jsonb_array_elements_text(coalesce(p_data->'people','[]'::jsonb)) x;
   if coalesce(cardinality(ids),0)>200 or exists(select from unnest(ids) i where not exists(select from public.characters c where c.id=i and archived_at is null)) then raise invalid_parameter_value;end if;
   insert into mesa_private.episodes(id,number,name,participants) values(p_id,(p_data->>'number')::integer,coalesce(p_data->>'name',''),coalesce(ids,'{}')) on conflict(id) do nothing;
  else
   if length(trim(coalesce(p_data->>'description','')))=0 or length(p_data->>'description')>3000 then
    raise exception 'Informe uma descrição de até 3000 caracteres.' using errcode='22023';
   end if;
   perform 1 from mesa_private.memberships where active and role='player' for share;
   select array_agg(mb.character_id order by c.name,c.id) into ids
    from mesa_private.memberships mb
    join public.characters c on c.id=mb.character_id
    where mb.active and mb.role='player' and c.archived_at is null;
   if coalesce(cardinality(ids),0)=0 then
    raise exception 'Não há jogadores vinculados para receber o teste.' using errcode='22023';
   end if;
   insert into mesa_private.tests(id,name,description,suggestion,episode_id)
   values(p_id,'Teste coletivo',trim(p_data->>'description'),
    jsonb_build_object('difficulty','','skill','','attr',''),
    (select id from mesa_private.episodes where ended is null))
   on conflict(id) do nothing returning * into t;
   if found then insert into mesa_private.entries(test_id,character_id) select p_id,unnest(ids);end if;
  end if;
 elsif p_action in ('end','cancel') then
  update mesa_private.tests set ended=now(),cancelled=p_action='cancel' where id=p_id and ended is null;
 elsif p_action='finish' then
  update mesa_private.episodes set ended=now(),notes=coalesce(p_data->>'notes','') where id=p_id and ended is null;
 elsif p_action='resume' then
  update mesa_private.episodes set ended=null where id=p_id and ended is not null;
 else raise invalid_parameter_value;end if;
 update public.session_signal set seq=seq+1;
end $$;
