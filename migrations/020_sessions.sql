alter table public.roll_events add column if not exists test_id uuid,add column if not exists episode_id uuid,add column if not exists skill_label text;
create table if not exists mesa_private.episodes(
 id uuid primary key, number int not null check(number between 1 and 999999), name text not null check(length(name)<=160),
 participants uuid[] not null, started timestamptz default now(), ended timestamptz, notes text not null default '' check(length(notes)<=20000));
create unique index if not exists current_episode on mesa_private.episodes((true)) where ended is null;
create table if not exists mesa_private.tests(
 id uuid primary key,name text not null check(length(name) between 1 and 160),description text check(length(description)<=3000),
 suggestion jsonb,episode_id uuid,started timestamptz default now(),ended timestamptz,cancelled boolean default false);
create table if not exists mesa_private.entries(
 test_id uuid references mesa_private.tests(id),character_id uuid references public.characters(id),
 roll_id uuid unique,completed boolean default false, primary key(test_id,character_id));
create table if not exists mesa_private.roll_plan(
 actor uuid,request uuid,test_id uuid,label text check(length(label)<=180),created timestamptz default now(),primary key(actor,request));
revoke all on mesa_private.episodes,mesa_private.tests,mesa_private.entries,mesa_private.roll_plan from public,anon,authenticated;
create table if not exists public.session_signal(singleton boolean primary key check(singleton),seq bigint default 0);
insert into public.session_signal values(true,0) on conflict do nothing;
alter table public.session_signal enable row level security;
revoke all on public.session_signal from public,anon,authenticated;
grant select on public.session_signal to authenticated;
drop policy if exists session_reader on public.session_signal;
create policy session_reader on public.session_signal for select to authenticated using ((select public.my_access()) is not null);
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime') and not exists(select from pg_publication_tables where pubname='supabase_realtime' and tablename='session_signal') then
 alter publication supabase_realtime add table public.session_signal;end if;
end $$;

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
 elsif p_action='resume' then
  update mesa_private.episodes set ended=null where id=p_id and ended is not null;
 else raise invalid_parameter_value;end if;
 update public.session_signal set seq=seq+1;
end $$;

create or replace function public.session_view(p_archive boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare m mesa_private.memberships;
begin
 select * into m from mesa_private.memberships where user_id=auth.uid() and active;
 if not found then raise insufficient_privilege;end if;
 return jsonb_build_object('episodes',coalesce((select jsonb_agg(case when m.role='director' then to_jsonb(s) else to_jsonb(s)-'notes' end order by started desc) from mesa_private.episodes s),'[]'),
 'tests',coalesce((select jsonb_agg(to_jsonb(t)||jsonb_build_object('entries',(select jsonb_agg(jsonb_build_object('id',e.character_id,'completed',e.completed,'event',
 (select to_jsonb(r) from public.roll_events r where r.roll_id=e.roll_id order by r.version desc limit 1)) order by e.character_id)
 from mesa_private.entries e where e.test_id=t.id)) order by t.started desc)
 from mesa_private.tests t where (p_archive or t.ended is null) and (m.role='director' or exists(select from mesa_private.entries where test_id=t.id and character_id=m.character_id))),'[]'));
end $$;
revoke all on function public.session_view(boolean),public.session_action(text,uuid,jsonb) from public,anon;
grant execute on function public.session_view(boolean),public.session_action(text,uuid,jsonb) to authenticated;

create or replace function public.roll_command(p_actor uuid,p_request uuid,p_params jsonb,p_result jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 plan mesa_private.roll_plan; ep uuid; ended_test boolean; done boolean; m mesa_private.memberships; r mesa_private.roll_receipts; h public.roll_events; e public.roll_events;
 action text:=p_params->>'step'; fresh boolean:=action in ('mnemosyne','coin','d6','roulette');
begin
 select * into m from mesa_private.memberships where user_id=p_actor and active for update;
 if not found then return '{"error":"Acesso revogado."}'; end if;
 select * into r from mesa_private.roll_receipts where actor=p_actor and request=p_request;
 if found then
   if r.params<>p_params then return '{"error":"Identificador já usado."}'; end if;
   select * into e from public.roll_events where seq=r.event_seq;
   return jsonb_build_object('event',e);
 end if;
 select * into h from public.roll_events where actor=p_actor order by seq desc limit 1;
 if (p_params->>'expected')::bigint is distinct from coalesce(h.seq,0) then
   return '{"error":"Sua jogada mudou em outra janela. Confira o histórico."}';
 end if;
 if fresh then
   if h.result#>>'{roll,phase}'='choose-loss' then return '{"error":"Escolha a perda primeiro."}'; end if;
 elsif h.roll_id is null or h.roll_id is distinct from (p_params->>'roll')::uuid or h.result->>'kind'<>'mnemosyne'
   or not coalesce(case action
     when 'lose' then h.result#>>'{roll,phase}'='choose-loss'
     when 'allin' then h.result#>>'{roll,phase}'='improved'
     else action in ('free','reroll') and h.result#>>'{roll,phase}'='initial' end,false)
 then return '{"error":"Etapa indisponível."}'; end if;
 if action='roulette' then
   perform pg_advisory_xact_lock(72831642);
   if not exists(select from public.roulette_call where id=p_request and actor=p_actor and amount=(p_params->>'count')::int and expires_at>clock_timestamp())
   then return '{"error":"Chamada expirada ou cancelada."}';end if;
   if exists(select from public.roll_events where step='roulette' and at+duration*interval '1 millisecond'>clock_timestamp()) then
     return '{"error":"Aguarde o giro da mesa terminar."}';
   end if;
 end if;
 if fresh then
   select * into plan from mesa_private.roll_plan where actor=p_actor and request=p_request;
   if found and action<>'mnemosyne' then return '{"error":"Teste inválido."}';end if;
   select id into ep from mesa_private.episodes where ended is null for share;
 else
   plan.test_id:=h.test_id;plan.label:=h.skill_label;ep:=h.episode_id;
 end if;
 if plan.test_id is not null then
   select ended is not null into ended_test from mesa_private.tests where id=plan.test_id for share;
   select completed into done from mesa_private.entries where test_id=plan.test_id and character_id=m.character_id and
     (fresh and roll_id is null or not fresh and roll_id=h.roll_id) for update;
   if not found or ((ended_test or done) and action<>'lose') then return '{"error":"Participação já registrada ou encerrada."}';end if;
 end if;
 if p_result is null then return jsonb_build_object('head',h.result); end if;
 insert into public.roll_events(episode_id,test_id,skill_label,actor,character_id,author,roll_id,version,step,result,duration,at)
 values(ep,plan.test_id,plan.label,p_actor,m.character_id,coalesce((select name from public.characters where id=m.character_id),'Diretor'),
 case when fresh then gen_random_uuid() else h.roll_id end,case when fresh then 1 else h.version+1 end,
 action,p_result,case action when 'roulette' then 5000
 when 'coin' then 1200 when 'lose' then 0 else 550 end,clock_timestamp()) returning * into e;
 if action='roulette' then update public.roulette_call set expires_at=clock_timestamp() where id=p_request;end if;
 if plan.test_id is not null then
  if fresh then update mesa_private.entries set roll_id=e.roll_id where test_id=plan.test_id and character_id=m.character_id;end if;
  update public.session_signal set seq=seq+1;
 end if;
 insert into mesa_private.roll_receipts values(p_actor,p_request,p_params,e.seq);
 return jsonb_build_object('event',e);
end $$;
revoke all on function public.roll_command(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.roll_command(uuid,uuid,jsonb,jsonb) to service_role;
