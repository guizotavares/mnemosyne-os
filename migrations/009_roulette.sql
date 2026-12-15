-- A chamada só contém intenção. O resultado continua vindo do motor da função mesa.
create table if not exists public.roulette_call (
 singleton boolean primary key default true check(singleton), id uuid not null,
 actor uuid not null, author text not null, amount int not null check(amount between 0 and 6),
 expires_at timestamptz not null
);
alter table public.roulette_call enable row level security;
revoke all on public.roulette_call from public,anon,authenticated;
grant select on public.roulette_call to authenticated;
drop policy if exists call_reader on public.roulette_call;
create policy call_reader on public.roulette_call for select to authenticated using ((select public.my_access()) is not null);
do $$ begin
 if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='roulette_call') then
  alter publication supabase_realtime add table public.roulette_call;
 end if;
end $$;
create or replace function public.roulette_ready(p_id uuid,p_amount int,p_cancel boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare m mesa_private.memberships; current_call public.roulette_call;
begin
 select * into m from mesa_private.memberships where user_id=auth.uid() and active for share;
 if not found then raise insufficient_privilege;end if;
 perform pg_advisory_xact_lock(72831642);
 select * into current_call from public.roulette_call where singleton;
 if p_cancel then
   if current_call.id is distinct from p_id or (m.role<>'director' and m.user_id<>current_call.actor) then raise insufficient_privilege;end if;
   update public.roulette_call set expires_at=clock_timestamp() where id=p_id;return;
 end if;
 if current_call.expires_at>clock_timestamp() then
   if current_call.id=p_id and current_call.actor=m.user_id and current_call.amount=p_amount then return;end if;
   raise exception 'Aguarde a chamada da mesa.' using errcode='40001';
 end if;
 if exists(select from public.roll_events where step='roulette' and at+duration*interval '1 millisecond'>clock_timestamp())
 then raise exception 'Aguarde o giro da mesa terminar.' using errcode='40001';end if;
 if exists(select from mesa_private.roll_receipts where actor=m.user_id and request=p_id) or
 (select result#>>'{roll,phase}' from public.roll_events where actor=m.user_id order by seq desc limit 1)='choose-loss'
 then raise invalid_parameter_value;end if;
 insert into public.roulette_call(singleton,id,actor,author,amount,expires_at)
 values(true,p_id,m.user_id,coalesce((select name from public.characters where id=m.character_id),'Diretor'),p_amount,clock_timestamp()+interval '60 seconds')
 on conflict(singleton) do update set id=excluded.id,actor=excluded.actor,author=excluded.author,amount=excluded.amount,expires_at=excluded.expires_at;
end $$;
revoke all on function public.roulette_ready(uuid,int,boolean) from public,anon,authenticated;
grant execute on function public.roulette_ready(uuid,int,boolean) to authenticated;
create or replace function public.roll_feed(p_before bigint default null)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('now',now(),'events',coalesce((select jsonb_agg(e order by e.seq desc)
 from (select * from public.roll_events where p_before is null or seq<p_before order by seq desc limit 30) e),'[]'),
 'call',(select to_jsonb(c) from public.roulette_call c where expires_at>now()),
 'steps',(select jsonb_agg(e order by seq desc) from public.roll_events e where e.roll_id in (
  select p.roll_id from (select roll_id from public.roll_events where p_before is null or seq<p_before order by seq desc limit 30) p)),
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
   if not exists(select from public.roulette_call where id=p_request and actor=p_actor and amount=(p_params->>'count')::int and expires_at>clock_timestamp())
   then return '{"error":"Chamada expirada ou cancelada."}';end if;
   if exists(select from public.roll_events where step='roulette' and at+duration*interval '1 millisecond'>clock_timestamp()) then
     return '{"error":"Aguarde o giro da mesa terminar."}';
   end if;
 end if;
 if p_result is null then return jsonb_build_object('head',h.result); end if;
 insert into public.roll_events(actor,character_id,author,roll_id,version,step,result,duration,at)
 values(p_actor,m.character_id,coalesce((select name from public.characters where id=m.character_id),'Diretor'),
 case when fresh then gen_random_uuid() else h.roll_id end,case when fresh then 1 else h.version+1 end,
 action,p_result,case action when 'roulette' then 5000
 when 'coin' then 1200 when 'lose' then 0 else 550 end,clock_timestamp()) returning * into e;
 if action='roulette' then update public.roulette_call set expires_at=clock_timestamp() where id=p_request;end if;
 insert into mesa_private.roll_receipts values(p_actor,p_request,p_params,e.seq);
 return jsonb_build_object('event',e);
end $$;
revoke all on function public.roll_command(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.roll_command(uuid,uuid,jsonb,jsonb) to service_role;
