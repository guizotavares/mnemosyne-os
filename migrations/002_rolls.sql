-- Append-only. Each event is also the snapshot of its step.
create table if not exists public.roll_events (
 seq bigint generated always as identity primary key,
 id uuid unique not null default gen_random_uuid(),
 actor uuid not null, character_id uuid references public.characters(id),
 author text not null, roll_id uuid not null, version int not null,
 step text not null, result jsonb not null,
 at timestamptz not null default clock_timestamp(), duration int not null,
 unique(roll_id,version)
);
create index if not exists roll_by_actor on public.roll_events(actor,seq desc);
create index if not exists roulette_by_time on public.roll_events(seq desc) where step='roulette';
create table if not exists mesa_private.roll_receipts(
 actor uuid, request uuid, params jsonb not null, event_seq bigint not null references public.roll_events(seq),
 primary key(actor,request)
);
revoke all on mesa_private.roll_receipts from public,anon,authenticated;
alter table public.roll_events enable row level security;
revoke all on public.roll_events from public,anon,authenticated;
grant select on public.roll_events to authenticated;
drop policy if exists roll_read on public.roll_events;
create policy roll_read on public.roll_events for select to authenticated using ((select public.my_access()) is not null);
do $$ begin
 if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='roll_events') then
 alter publication supabase_realtime add table public.roll_events;
 end if;
end $$;

create or replace function public.roll_feed(p_before bigint default null)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('now',now(),'events',coalesce((select jsonb_agg(e order by e.seq desc)
 from (select * from public.roll_events where p_before is null or seq<p_before order by seq desc limit 30) e),'[]'),
 'mine',(select to_jsonb(m) from public.roll_events m where actor=auth.uid() order by seq desc limit 1),
 'spin',(select to_jsonb(s) from public.roll_events s where step='roulette' and at+duration*interval '1 millisecond'>now() order by seq desc limit 1))
$$;
revoke all on function public.roll_feed(bigint) from public,anon;
grant execute on function public.roll_feed(bigint) to authenticated;

create or replace function public.roll_command(p_actor uuid,p_request uuid,p_params jsonb,p_result jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 m mesa_private.memberships; r mesa_private.roll_receipts; h public.roll_events; e public.roll_events;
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
   if exists(select from public.roll_events where step='roulette' and at+duration*interval '1 millisecond'>clock_timestamp()) then
     return '{"error":"Aguarde o giro da mesa terminar."}';
   end if;
 end if;
 if p_result is null then return jsonb_build_object('head',h.result); end if;
 insert into public.roll_events(actor,character_id,author,roll_id,version,step,result,duration)
 values(p_actor,m.character_id,coalesce((select name from public.characters where id=m.character_id),'Diretor'),
 case when fresh then gen_random_uuid() else h.roll_id end,case when fresh then 1 else h.version+1 end,
 action,p_result,case action when 'roulette' then case when p_params->>'count'='6' then 0 else 5000 end
 when 'coin' then 1200 when 'lose' then 0 else 550 end) returning * into e;
 insert into mesa_private.roll_receipts values(p_actor,p_request,p_params,e.seq);
 return jsonb_build_object('event',e);
end $$;
revoke all on function public.roll_command(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.roll_command(uuid,uuid,jsonb,jsonb) to service_role;
