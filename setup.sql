-- Fase 1. Executar como administrador no SQL Editor do projeto.
begin;
create schema if not exists mesa_private;
revoke all on schema mesa_private from public, anon, authenticated;
create table if not exists public.characters (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  version integer not null default 1,
  updated_at timestamptz not null default now()
);
create table if not exists mesa_private.memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('director','player')),
  character_id uuid references public.characters(id),
  active boolean not null default true,
  check ((role = 'director') = (character_id is null))
);
create unique index if not exists one_director on mesa_private.memberships(role) where active and role='director';
create unique index if not exists one_owner on mesa_private.memberships(character_id) where active and role='player';
create table if not exists mesa_private.invites (
  digest text primary key check (digest ~ '^[0-9a-f]{64}$'),
  character_id uuid not null references public.characters(id),
  expires_at timestamptz not null default now() + interval '24 hours',
  revoked_at timestamptz,
  consumed_at timestamptz
);
create unique index if not exists one_open_invite on mesa_private.invites(character_id)
  where revoked_at is null and consumed_at is null;
create table if not exists mesa_private.invite_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  since timestamptz not null,
  attempts integer not null
);
create table if not exists mesa_private.director_notes (
  id uuid primary key default gen_random_uuid(), body text not null
);
create or replace function mesa_private.validate_director() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.role='director' and not exists (
    select from auth.users where id=new.user_id and is_anonymous is false and email_confirmed_at is not null
  ) then raise exception 'Escolha uma conta permanente com e-mail confirmado.'; end if;
  return new;
end $$;
drop trigger if exists validate_director on mesa_private.memberships;
create trigger validate_director before insert or update on mesa_private.memberships
  for each row execute function mesa_private.validate_director();

create or replace function public.my_access() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('role',role,'character_id',character_id)
  from mesa_private.memberships where user_id=auth.uid() and active
$$;
alter table public.characters enable row level security;
revoke all on public.characters from public, anon, authenticated;
grant select on public.characters to authenticated;
drop policy if exists active_table_members on public.characters;
create policy active_table_members on public.characters for select to authenticated
  using ((select public.my_access()) is not null);

create or replace function public.create_character(p_name text) returns uuid
language plpgsql security definer set search_path='' as $$
declare new_id uuid;
begin
  perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
  if not found then raise insufficient_privilege; end if;
  insert into public.characters(name) values(trim(p_name)) returning id into new_id;
  return new_id;
end $$;

create or replace function public.rename_character(p_id uuid, p_name text, p_version integer) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform from public.characters where id=p_id for update;
  perform from mesa_private.memberships where user_id=auth.uid() and active
      and (role='director' or character_id=p_id) for share;
  if not found then raise insufficient_privilege; end if;
  update public.characters set name=trim(p_name), version=version+1, updated_at=clock_timestamp()
    where id=p_id and version=p_version;
  if not found then raise exception using errcode='40001',message='A ficha mudou. Confira o nome atual antes de salvar.'; end if;
end $$;

-- Apenas a Edge autenticada como infraestrutura invoca esta transação.
create or replace function public.invite_command(p_actor uuid,p_action text,p_character uuid,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  ticket mesa_private.invites%rowtype;
  target public.characters%rowtype;
  attempts integer;
  invalid constant jsonb := '{"error":"Convite indisponível. Peça um novo link ao Diretor."}';
begin
  if p_action in ('peek','redeem') then
    if not exists(select from auth.users where id=p_actor and is_anonymous) then
      return jsonb_build_object('error','Abra o convite em um perfil de jogador.');
    end if;
    insert into mesa_private.invite_limits as lim values(p_actor,now(),1)
      on conflict(user_id) do update set
        attempts=case when lim.since <= now()-interval '1 minute' then 1 else least(lim.attempts+1,1000) end,
        since=case when lim.since <= now()-interval '1 minute' then now() else lim.since end
      returning lim.attempts into attempts;
    if attempts>20 then return '{"error":"Aguarde um minuto antes de tentar novamente."}'; end if;
    select character_id into p_character from mesa_private.invites where digest=p_digest;
    if not found then return invalid; end if;
    select * into target from public.characters where id=p_character for update;
    select * into ticket from mesa_private.invites where digest=p_digest for update;
    if ticket.revoked_at is not null or ticket.consumed_at is not null or ticket.expires_at<=clock_timestamp()
      then return invalid; end if;
    if exists(select from mesa_private.memberships where active and (user_id=p_actor or character_id=p_character))
      then return invalid; end if;
    if p_action='peek' then return jsonb_build_object('name',target.name); end if;
    insert into mesa_private.memberships(user_id,role,character_id) values(p_actor,'player',p_character)
      on conflict(user_id) do update set active=true, character_id=excluded.character_id,role='player'
      where not mesa_private.memberships.active and mesa_private.memberships.role='player';
    if not found then return invalid; end if;
    update mesa_private.invites set consumed_at=clock_timestamp() where digest=p_digest;
    return '{"ok":true}';
  end if;

  perform from mesa_private.memberships where user_id=p_actor and role='director' and active for share;
  if not found then raise insufficient_privilege; end if;
  select * into target from public.characters where id=p_character for update;
  if not found then return '{"error":"Personagem indisponível."}'; end if;
  if p_action not in ('issue','replace','cancel','disconnect') or p_action is null then raise invalid_parameter_value; end if;
  if p_action='issue' and exists(select from mesa_private.memberships where active and character_id=p_character) then
    return '{"error":"Já existe um vínculo. Use Trocar dispositivo para substituí-lo."}';
  end if;
  update mesa_private.invites set revoked_at=now() where character_id=p_character and revoked_at is null and consumed_at is null;
  if p_action in ('replace','disconnect') then
    update mesa_private.memberships set active=false where character_id=p_character and active;
  end if;
  if p_action in ('issue','replace') then
    insert into mesa_private.invites(digest,character_id) values(p_digest,p_character);
  end if;
  return '{"ok":true}';
end $$;
revoke all on all tables in schema mesa_private from public, anon, authenticated;
revoke all on function public.my_access(),public.create_character(text),public.rename_character(uuid,text,integer)
  from public,anon,authenticated;
grant execute on function public.my_access(),public.create_character(text),public.rename_character(uuid,text,integer)
  to authenticated;
revoke all on function public.invite_command(uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.invite_command(uuid,text,uuid,text) to service_role;
do $$
begin
  if not exists(select from pg_publication where pubname='supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='characters') then
    alter publication supabase_realtime add table public.characters;
  end if;
end $$;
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
create table if not exists public.sheet_fields(
 character_id uuid references public.characters(id) not null,
 field text not null, value jsonb, version integer not null default 1,
 created_at timestamptz not null default clock_timestamp(),
 primary key(character_id,field)
);
alter table public.sheet_fields enable row level security;
revoke all on public.sheet_fields from public,anon,authenticated;
grant select on public.sheet_fields to authenticated;
drop policy if exists sheet_members on public.sheet_fields;
create policy sheet_members on public.sheet_fields for select to authenticated
 using ((select public.my_access()) is not null);
do $$ begin
 if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='sheet_fields') then
 alter publication supabase_realtime add table public.sheet_fields;
 end if;
end $$;

create or replace function mesa_private.check_sheet(k text,v jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit'
    when 'advantage' then 'name effect used'
    when 'item' then 'name quantity effect'
    when 'experience' then 'name effect used type'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods'
    when 'condition' then 'name active'
    when 'shield' then 'armored loss'
    else 'name capacity effect mods frequency used upgradeUsed' end;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=case when v->>'armored'='true' then 6 else 3 end;end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleMods','vehicleCapacity','cyberNotes','fashion','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k in ('breath','limit') then 12
  when k in ('adrenaline','bullets','speed','_loss') then 6
  when k in ('evolution','hero') or k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $$;
revoke all on function mesa_private.check_sheet(text,jsonb) from public,anon,authenticated;

create or replace function public.save_sheet(p_id uuid,p_field text,p_value jsonb,p_version int)
returns public.sheet_fields language plpgsql security definer set search_path='' as $$
declare rec public.sheet_fields;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and (role='director' or character_id=p_id) for share;
 if not found then raise insufficient_privilege;end if;
 if left(p_field,1)='_' or not coalesce(mesa_private.check_sheet(p_field,p_value),false) then raise exception 'Campo ou valor inválido' using errcode='22023'; end if;
 if p_version=0 and p_value is not null then
  insert into public.sheet_fields(character_id,field,value) values(p_id,p_field,p_value)
  on conflict do nothing returning * into rec;
 else
  update public.sheet_fields set value=p_value,version=version+1
  where character_id=p_id and field=p_field and version=p_version and value is not null returning * into rec;
 end if;
 if not found then raise exception 'Ficha alterada' using errcode='40001';end if;
 return rec;
end $$;
revoke all on function public.save_sheet(uuid,text,jsonb,int) from public,anon,authenticated;
grant execute on function public.save_sheet(uuid,text,jsonb,int) to authenticated;

alter table public.characters add column if not exists archived_at timestamptz;
drop policy if exists active_table_members on public.characters;
create policy active_table_members on public.characters for select to authenticated
 using (archived_at is null and (select public.my_access()) is not null);
drop policy if exists sheet_members on public.sheet_fields;
create policy sheet_members on public.sheet_fields for select to authenticated
 using (exists(select from public.characters c where c.id=character_id));

-- Returns access status only to the director. No names of accounts or tokens.
create or replace function public.team_admin()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if (public.my_access()->>'role') is distinct from 'director' then raise insufficient_privilege;end if;
 return coalesce((select jsonb_agg(jsonb_build_object(
 'id',c.id,'name',c.name,'version',c.version,'status',case
 when archived_at is not null then 'archived'
 when exists(select from mesa_private.memberships m where m.character_id=c.id and m.active) then 'linked'
 when exists(select from mesa_private.invites i where i.character_id=c.id and revoked_at is null and consumed_at is null and expires_at>now()) then 'invited'
 else 'open' end) order by c.name,c.id) from public.characters c),'[]'::jsonb);
end $$;

create or replace function public.archive_character(p_id uuid,p_version int,p_archive boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if (public.my_access()->>'role') is distinct from 'director' then raise insufficient_privilege;end if;
 perform from public.characters where id=p_id and version=p_version
   and (archived_at is null)=p_archive for update;
 if not found then raise exception 'Personagem alterado' using errcode='40001';end if;
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_archive then
  update mesa_private.memberships set active=false where character_id=p_id and active;
  update mesa_private.invites set revoked_at=clock_timestamp() where character_id=p_id and revoked_at is null and consumed_at is null;
 end if;
 update public.characters set archived_at=case when p_archive then clock_timestamp() end,
  version=version+1,updated_at=clock_timestamp() where id=p_id;
end $$;
revoke all on function public.team_admin(),public.archive_character(uuid,int,boolean) from public,anon,authenticated;
grant execute on function public.team_admin(),public.archive_character(uuid,int,boolean) to authenticated;
create or replace function public.invite_command(p_actor uuid,p_action text,p_character uuid,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  ticket mesa_private.invites%rowtype;
  target public.characters%rowtype;
  attempts integer;
  invalid constant jsonb := '{"error":"Convite indisponível. Peça um novo link ao Diretor."}';
begin
  if p_action in ('peek','redeem') then
    if not exists(select from auth.users where id=p_actor and is_anonymous) then
      return jsonb_build_object('error','Abra o convite em um perfil de jogador.');
    end if;
    insert into mesa_private.invite_limits as lim values(p_actor,now(),1)
      on conflict(user_id) do update set
        attempts=case when lim.since <= now()-interval '1 minute' then 1 else least(lim.attempts+1,1000) end,
        since=case when lim.since <= now()-interval '1 minute' then now() else lim.since end
      returning lim.attempts into attempts;
    if attempts>20 then return '{"error":"Aguarde um minuto antes de tentar novamente."}'; end if;
    select character_id into p_character from mesa_private.invites where digest=p_digest;
    if not found then return invalid; end if;
    select * into target from public.characters where id=p_character and archived_at is null for update;
    if not found then return invalid; end if;
    select * into ticket from mesa_private.invites where digest=p_digest for update;
    if ticket.revoked_at is not null or ticket.consumed_at is not null or ticket.expires_at<=clock_timestamp()
      then return invalid; end if;
    if exists(select from mesa_private.memberships where active and (user_id=p_actor or character_id=p_character))
      then return invalid; end if;
    if p_action='peek' then return jsonb_build_object('name',target.name); end if;
    insert into mesa_private.memberships(user_id,role,character_id) values(p_actor,'player',p_character)
      on conflict(user_id) do update set active=true, character_id=excluded.character_id,role='player'
      where not mesa_private.memberships.active and mesa_private.memberships.role='player';
    if not found then return invalid; end if;
    update mesa_private.invites set consumed_at=clock_timestamp() where digest=p_digest;
    update public.characters set updated_at=clock_timestamp() where id=p_character;
    return '{"ok":true}';
  end if;

  perform from mesa_private.memberships where user_id=p_actor and role='director' and active for share;
  if not found then raise insufficient_privilege; end if;
  select * into target from public.characters where id=p_character and archived_at is null for update;
  if not found then return '{"error":"Personagem indisponível."}'; end if;
  if p_action not in ('issue','replace','cancel','disconnect') or p_action is null then raise invalid_parameter_value; end if;
  if p_action='issue' and exists(select from mesa_private.memberships where active and character_id=p_character) then
    return '{"error":"Já existe um vínculo. Use Trocar dispositivo para substituí-lo."}';
  end if;
  update mesa_private.invites set revoked_at=now() where character_id=p_character and revoked_at is null and consumed_at is null;
  if p_action in ('replace','disconnect') then
    update mesa_private.memberships set active=false where character_id=p_character and active;
  end if;
  if p_action in ('issue','replace') then
    insert into mesa_private.invites(digest,character_id) values(p_digest,p_character);
  end if;
  update public.characters set updated_at=clock_timestamp() where id=p_character;
  return '{"ok":true}';
end $$;
create or replace function public.rename_character(p_id uuid, p_name text, p_version integer) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform from public.characters where id=p_id and archived_at is null for update;
  if not found then raise insufficient_privilege;end if;
  perform from mesa_private.memberships where user_id=auth.uid() and active
      and (role='director' or character_id=p_id) for share;
  if not found then raise insufficient_privilege; end if;
  update public.characters set name=trim(p_name), version=version+1, updated_at=clock_timestamp()
    where id=p_id and version=p_version;
  if not found then raise exception using errcode='40001',message='A ficha mudou. Confira o nome atual antes de salvar.'; end if;
end $$;
create or replace function public.save_sheet(p_id uuid,p_field text,p_value jsonb,p_version int)
returns public.sheet_fields language plpgsql security definer set search_path='' as $$
declare rec public.sheet_fields;
begin
 perform from public.characters where id=p_id and archived_at is null for share;
 if not found then raise insufficient_privilege;end if;
 perform from mesa_private.memberships where user_id=auth.uid() and active and (role='director' or character_id=p_id) for share;
 if not found then raise insufficient_privilege;end if;
 if left(p_field,1)='_' or not coalesce(mesa_private.check_sheet(p_field,p_value),false) then raise exception 'Campo ou valor inválido' using errcode='22023'; end if;
 if p_version=0 and p_value is not null then
  insert into public.sheet_fields(character_id,field,value) values(p_id,p_field,p_value)
  on conflict do nothing returning * into rec;
 else
  update public.sheet_fields set value=p_value,version=version+1
  where character_id=p_id and field=p_field and version=p_version and value is not null returning * into rec;
 end if;
 if not found then raise exception 'Ficha alterada' using errcode='40001';end if;
 return rec;
end $$;

-- Realtime broadcasts invalidation counters only. Drafts and grants never enter the feed.
create table if not exists mesa_private.scene_drafts(
 id uuid primary key, name text not null, notes text not null default '',
 modules jsonb not null, version int not null default 1, saved_at timestamptz not null default now()
);
create table if not exists mesa_private.active_scene(
 singleton boolean primary key default true check(singleton),
 source uuid references mesa_private.scene_drafts, name text not null, modules jsonb not null
);
create table if not exists mesa_private.scene_states(
 module_id uuid, field text, value jsonb not null, version int not null default 1,
 primary key(module_id,field)
);
revoke all on mesa_private.scene_drafts,mesa_private.active_scene,mesa_private.scene_states from public,anon,authenticated;
create table if not exists public.scene_signal(
 singleton boolean primary key default true check(singleton),
 revision int not null default 0, seq bigint not null default 0
);
insert into public.scene_signal(singleton) values(true) on conflict do nothing;
alter table public.scene_signal enable row level security;
revoke all on public.scene_signal from public,anon,authenticated;
grant select on public.scene_signal to authenticated;
drop policy if exists scene_reader on public.scene_signal;
create policy scene_reader on public.scene_signal for select to authenticated using ((select public.my_access()) is not null);
do $$ begin
 if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='scene_signal') then
 alter publication supabase_realtime add table public.scene_signal;
 end if;
end $$;

create or replace function mesa_private.scene_fields(kind text) returns text[] language sql immutable set search_path='' as $$
 select case kind when 'chase' then array['progress','speed'] when 'enemy' then array['breath','status'] when 'hack' then array['status'] end
$$;
create or replace function mesa_private.scene_limit(m jsonb,k text) returns int language sql immutable set search_path='' as $$
 select case k when 'progress' then (m->>'goal')::int when 'speed' then 6 when 'breath' then (m->>'capacity')::int end
$$;
create or replace function mesa_private.check_scene_value(m jsonb,k text,v jsonb) returns void language plpgsql immutable set search_path='' as $$
begin
 if v is null or not coalesce(k=any(mesa_private.scene_fields(m->>'kind')),false) then raise invalid_parameter_value;end if;
 if k='status' then
  if jsonb_typeof(v)<>'string' or length(v#>>'{}')>4000 then raise invalid_parameter_value; end if;
 elsif jsonb_typeof(v)<>'number' or v::text!~'^[0-9]+$' or not coalesce(v::text::int<=mesa_private.scene_limit(m,k),false) then
  raise exception 'Valor fora da barra. Confira o limite e o valor ao vivo.' using errcode='22023';
 end if;
end $$;

create or replace function public.scene_library() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege;end if;
 return coalesce((select jsonb_agg(to_jsonb(d) order by saved_at desc,id) from mesa_private.scene_drafts d),'[]');
end $$;
create or replace function public.save_scene(p_id uuid,p_version int,p_name text,p_notes text,p_modules jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $$;

-- Use the same whitelist for the player snapshot, previews and write checks.
create or replace function mesa_private.scene_shows(m jsonb,k text) returns boolean language sql immutable set search_path='' as $$
 select (m->'visible'='true'::jsonb) and not (m->'hidden' ? k)
$$;
create or replace function mesa_private.scene_view(p_name text,p_modules jsonb,p_director boolean,p_character uuid,p_keep boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective']
    when 'hack' then array['description','subject','defense','cost']
    else array['description','defense','attack','ability'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $$;

create or replace function public.scene_snapshot(p_preview uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a jsonb:=public.my_access(); admin boolean:=a->>'role'='director'; live mesa_private.active_scene; draft mesa_private.scene_drafts; result jsonb;
begin
 if a is null then raise insufficient_privilege;end if;
 select * into live from mesa_private.active_scene;
 select jsonb_build_object('seq',seq,'revision',revision) into result from public.scene_signal;
 if p_preview is not null then
  if not admin then raise insufficient_privilege;end if;
  select * into strict draft from mesa_private.scene_drafts where id=p_preview;
  return result||mesa_private.scene_view(draft.name,draft.modules,false,null,live.source=p_preview);
 end if;
 if live.source is null then return result;end if;
 if admin then result:=result||jsonb_build_object('source',live.source);end if;
 return result||mesa_private.scene_view(live.name,live.modules,admin,(a->>'character_id')::uuid,true);
end $$;

create or replace function public.publish_scene(p_id uuid,p_version int,p_seq bigint)
returns void language plpgsql security definer set search_path='' as $$
declare d mesa_private.scene_drafts; m jsonb; k text; previous uuid; v jsonb;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 perform from public.scene_signal where seq=p_seq for update;
 if not found then raise exception 'A mesa mudou. Confira a cena antes de publicar.' using errcode='40001';end if;
 select * into d from mesa_private.scene_drafts where id=p_id and version=p_version for share;
 if not found then raise exception 'O rascunho mudou. Reabra a cena.' using errcode='40001';end if;
 select source into previous from mesa_private.active_scene;
 delete from mesa_private.scene_states s where previous is distinct from p_id or not exists(
  select from jsonb_array_elements(d.modules) m2 where (m2->>'id')::uuid=s.module_id and s.field=any(mesa_private.scene_fields(m2->>'kind')));
 for m in select value from jsonb_array_elements(d.modules) loop
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   insert into mesa_private.scene_states(module_id,field,value) values((m->>'id')::uuid,k,m->'initial'->k) on conflict do nothing;
   select value into strict v from mesa_private.scene_states where module_id=(m->>'id')::uuid and field=k;
   perform mesa_private.check_scene_value(m,k,v);
  end loop;
 end loop;
 insert into mesa_private.active_scene(singleton,source,name,modules) values(true,d.id,d.name,d.modules)
 on conflict(singleton) do update set source=excluded.source,name=excluded.name,modules=excluded.modules;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;

create or replace function public.change_scene_state(p_revision int,p_module uuid,p_field text,p_value jsonb,p_version int)
returns void language plpgsql security definer set search_path='' as $$
declare actor mesa_private.memberships; m jsonb;
begin
 select * into actor from mesa_private.memberships where user_id=auth.uid() and active for share;
 if not found then raise insufficient_privilege;end if;
 perform from public.scene_signal where revision=p_revision for update;
 if not found then raise exception 'A cena mudou.' using errcode='40001';end if;
 select x into m from mesa_private.active_scene l cross join lateral jsonb_array_elements(l.modules) x where (x->>'id')::uuid=p_module;
 if m is null or not coalesce(p_field=any(mesa_private.scene_fields(m->>'kind')),false) then raise insufficient_privilege;end if;
 if actor.role<>'director' and not coalesce(mesa_private.scene_shows(m,'name') and mesa_private.scene_shows(m,p_field)
   and ((m->'allow'->p_field) ? actor.character_id::text),false) then raise insufficient_privilege;end if;
 perform mesa_private.check_scene_value(m,p_field,p_value);
 update mesa_private.scene_states set value=p_value,version=version+1 where module_id=p_module and field=p_field and version=p_version;
 if not found then raise exception 'Estado alterado. Confira o valor da mesa.' using errcode='40001';end if;
 update public.scene_signal set seq=seq+1 where singleton;
end $$;
revoke all on function mesa_private.scene_fields(text),mesa_private.scene_limit(jsonb,text),mesa_private.check_scene_value(jsonb,text,jsonb),mesa_private.scene_shows(jsonb,text),mesa_private.scene_view(text,jsonb,boolean,uuid,boolean) from public,anon,authenticated;
revoke all on function public.scene_library(),public.save_scene(uuid,int,text,text,jsonb),public.scene_snapshot(uuid),
 public.publish_scene(uuid,int,bigint),public.change_scene_state(int,uuid,text,jsonb,int) from public,anon,authenticated;
grant execute on function public.scene_library(),public.save_scene(uuid,int,text,text,jsonb),public.scene_snapshot(uuid),
 public.publish_scene(uuid,int,bigint),public.change_scene_state(int,uuid,text,jsonb,int) to authenticated;
-- Only the existing scene signal goes to Realtime.
create table if not exists mesa_private.network_state(
 module_id uuid not null,node_id uuid not null,hacked boolean not null default false,
 status text not null default '',version int not null default 1,primary key(module_id,node_id)
);
revoke all on mesa_private.network_state from public,anon,authenticated;

create or replace function mesa_private.check_network(m jsonb)
returns void language plpgsql immutable set search_path='' as $$
declare n jsonb; e jsonb; ids uuid[]; k text; links text[]:='{}'; pair text; edge_ids uuid[]:='{}';
begin
 if jsonb_typeof(m->'nodes') is distinct from 'array' or jsonb_typeof(m->'edges') is distinct from 'array'
 or jsonb_typeof(m->'runners') is distinct from 'array' then raise invalid_parameter_value;end if;
 select array_agg((x->>'id')::uuid) into ids from jsonb_array_elements(m->'nodes') x;
 if cardinality(ids)<>(select count(distinct u) from unnest(ids) u) then raise invalid_parameter_value;end if;
 for n in select value from jsonb_array_elements(m->'nodes') loop
  if (n->>'id')::uuid::text is distinct from n->>'id' or (n->>'id') is null
    or jsonb_typeof(n->'visible') is distinct from 'boolean'
    or jsonb_typeof(n->'x') is distinct from 'number' or jsonb_typeof(n->'y') is distinct from 'number'
    or abs((n->>'x')::numeric)>10000000 or abs((n->>'y')::numeric)>10000000
    or not coalesce(n->>'type' in ('entry','firewall','ice','device','file','node'),false)
    or not coalesce(n->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(n->'name') is distinct from 'string' or length(trim(n->>'name')) not between 1 and 160
    then raise invalid_parameter_value;end if;
  foreach k in array array['description','defense','effect','status'] loop
   if n ? k and (jsonb_typeof(n->k)<>'string' or length(n->>k)>4000) then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 for e in select value from jsonb_array_elements(m->'edges') loop
  pair:=least(e->>'source',e->>'target')||greatest(e->>'source',e->>'target');
  if not coalesce((e->>'source')::uuid=any(ids) and (e->>'target')::uuid=any(ids),false)
    or e->>'source'=e->>'target' or (e->>'source')::uuid::text<>e->>'source' or (e->>'target')::uuid::text<>e->>'target'
    or (e->>'id') is null or (e->>'id')::uuid=any(edge_ids) or pair=any(links)
    or not coalesce(e->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(e->'label') is distinct from 'string' or length(e->>'label')>160 then raise invalid_parameter_value; end if;
  edge_ids:=array_append(edge_ids,(e->>'id')::uuid);links:=array_append(links,pair);
 end loop;
end $$;

-- Accessible means one visible edge away from an entry or a manually released node.
create or replace function mesa_private.network_view(m jsonb,admin boolean,actor uuid,keep_live boolean)
returns jsonb language sql stable set search_path='' as $$
 with nodes as materialized (
  select n,ord,n->>'id' id,(n->>'visible')::boolean visible,
   case when n->>'type'='entry' then true else coalesce(s.hacked,false) end opened,
   coalesce(s.status,n->>'status','') status,coalesce(s.version,1) version
  from jsonb_array_elements(m->'nodes') with ordinality t(n,ord)
  left join mesa_private.network_state s on keep_live and s.module_id=(m->>'id')::uuid and s.node_id=(n->>'id')::uuid
  where admin or (n->>'visible')::boolean
 ), links as materialized (
  select e,t.ord,a.id a,b.id b,a.opened and a.visible a_open,b.opened and b.visible b_open
  from jsonb_array_elements(m->'edges') with ordinality t(e,ord)
  join nodes a on a.id=e->>'source' join nodes b on b.id=e->>'target'
 ), reachable as (
  select a id from links where b_open union select b from links where a_open
 )
 select jsonb_build_object('control',admin or coalesce((m->'runners') ? actor::text,false),
 'nodes',coalesce((select jsonb_agg(jsonb_build_object(
 'id',id,'name',n->'name','type',n->'type','visible',visible,'color',n->'color','x',n->'x','y',n->'y',
 'defense',n->'defense','description',n->'description','effect',n->'effect',
 'status',status,'version',version,'access',case when n->>'type'='entry' then 'entry' when opened then 'hacked'
 when id in (select id from reachable) then 'available' else 'locked' end) order by ord) from nodes),'[]'),
 'edges',coalesce((select jsonb_agg(jsonb_build_object('id',e->'id','source',a,'target',b,'color',e->'color','label',e->'label') order by ord) from links),'[]'))
$$;

create or replace function public.change_network_node(p_revision int,p_module uuid,p_node uuid,p_version int,p_hacked boolean,p_status text)
returns void language plpgsql security definer set search_path='' as $$
declare a mesa_private.memberships; m jsonb; n jsonb; admin boolean;
begin
 select * into a from mesa_private.memberships where user_id=auth.uid() and active for share;
 if not found then raise insufficient_privilege;end if;
 admin:=a.role='director';
 perform from public.scene_signal where revision=p_revision for update;
 if not found then raise exception 'A cena mudou.' using errcode='40001';end if;
 select x into m from mesa_private.active_scene l cross join lateral jsonb_array_elements(l.modules) x
 where x->>'kind'='net' and x->>'id'=p_module::text;
 if m is null or (not admin and not coalesce(mesa_private.scene_shows(m,'name') and (m->'runners') ? a.character_id::text,false)) then raise insufficient_privilege;end if;
 select x into n from jsonb_array_elements(mesa_private.network_view(m,admin,a.character_id,true)->'nodes') x where x->>'id'=p_node::text;
 if n is null or (p_hacked is null)=(p_status is null) or length(p_status)>4000 then raise insufficient_privilege;end if;
 if p_hacked is not null and (n->>'access')<>(case when p_hacked then 'available' else 'hacked' end) then
  raise exception 'O nó não está disponível para esta ação.' using errcode='40001';end if;
 update mesa_private.network_state set hacked=coalesce(p_hacked,hacked),status=coalesce(p_status,status),version=version+1
 where module_id=p_module and node_id=p_node and version=p_version;
 if not found then raise exception 'O nó mudou. Confira a rede.' using errcode='40001';end if;
 update public.scene_signal set seq=seq+1 where singleton;
end $$;
revoke all on function mesa_private.check_network(jsonb),mesa_private.network_view(jsonb,boolean,uuid,boolean),public.change_network_node(int,uuid,uuid,int,boolean,text) from public,anon,authenticated;
grant execute on function public.change_network_node(int,uuid,uuid,int,boolean,text) to authenticated;
create or replace function mesa_private.scene_fields(kind text) returns text[] language sql immutable set search_path='' as $$
 select case kind when 'net' then array['trace'] when 'chase' then array['progress','speed'] when 'enemy' then array['breath','status'] when 'hack' then array['status'] end
$$;
create or replace function mesa_private.scene_limit(m jsonb,k text) returns int language sql immutable set search_path='' as $$
 select case k when 'trace' then 6 when 'progress' then (m->>'goal')::int when 'speed' then 6 when 'breath' then (m->>'capacity')::int end
$$;
create or replace function public.save_scene(p_id uuid,p_version int,p_name text,p_notes text,p_modules jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $$;
create or replace function mesa_private.scene_view(p_name text,p_modules jsonb,p_director boolean,p_character uuid,p_keep boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective']
    when 'hack' then array['description','subject','defense','cost']
    else array['description','defense','attack','ability'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $$;
-- Keep cleanup scoped to obsolete nodes. Hosted Supabase rejects unfiltered deletes.
create or replace function public.publish_scene(p_id uuid,p_version int,p_seq bigint)
returns void language plpgsql security definer set search_path='' as $$
declare d mesa_private.scene_drafts; m jsonb; k text; previous uuid; v jsonb;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 perform from public.scene_signal where seq=p_seq for update;
 if not found then raise exception 'A mesa mudou. Confira a cena antes de publicar.' using errcode='40001';end if;
 select * into d from mesa_private.scene_drafts where id=p_id and version=p_version for share;
 if not found then raise exception 'O rascunho mudou. Reabra a cena.' using errcode='40001';end if;
 select source into previous from mesa_private.active_scene;
 delete from mesa_private.scene_states s where previous is distinct from p_id or not exists(
  select from jsonb_array_elements(d.modules) m2 where (m2->>'id')::uuid=s.module_id and s.field=any(mesa_private.scene_fields(m2->>'kind')));
 delete from mesa_private.network_state s where previous is distinct from p_id or not exists(
   select from jsonb_array_elements(d.modules) mod cross join lateral jsonb_array_elements(mod->'nodes') n
   where mod->>'kind'='net' and mod->>'id'=s.module_id::text and n->>'id'=s.node_id::text);
 for m in select value from jsonb_array_elements(d.modules) loop
  if m->>'kind'='net' then
   perform mesa_private.check_network(m);
   insert into mesa_private.network_state(module_id,node_id,status)
    select (m->>'id')::uuid,(n->>'id')::uuid,coalesce(n->>'status','') from jsonb_array_elements(m->'nodes') n
    on conflict do nothing;
  end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   insert into mesa_private.scene_states(module_id,field,value) values((m->>'id')::uuid,k,m->'initial'->k) on conflict do nothing;
   select value into strict v from mesa_private.scene_states where module_id=(m->>'id')::uuid and field=k;
   perform mesa_private.check_scene_value(m,k,v);
  end loop;
 end loop;
 insert into mesa_private.active_scene(singleton,source,name,modules) values(true,d.id,d.name,d.modules)
 on conflict(singleton) do update set source=excluded.source,name=excluded.name,modules=excluded.modules;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;

create or replace function public.scene_snapshot(p_preview uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a jsonb:=public.my_access(); admin boolean:=a->>'role'='director'; live mesa_private.active_scene; draft mesa_private.scene_drafts; result jsonb;
begin
 if a is null then raise insufficient_privilege;end if;
 select * into live from mesa_private.active_scene;
 select jsonb_build_object('seq',seq,'revision',revision) into result from public.scene_signal;
 if p_preview is not null then
  if not admin then raise insufficient_privilege;end if;
  select * into strict draft from mesa_private.scene_drafts where id=p_preview;
  return result||jsonb_build_object('draftVersion',draft.version)||mesa_private.scene_view(draft.name,draft.modules,false,null,live.source=p_preview);
 end if;
 if live.source is null then return result;end if;
 if admin then
  select * into strict draft from mesa_private.scene_drafts where id=live.source;
  result:=result||jsonb_build_object('source',live.source,'draftVersion',draft.version,
     'unpublished',draft.name is distinct from live.name or draft.modules is distinct from live.modules);
 end if;
 return result||mesa_private.scene_view(live.name,live.modules,admin,(a->>'character_id')::uuid,true);
end $$;

revoke all on function public.publish_scene(uuid,int,bigint),public.scene_snapshot(uuid) from public,anon;
grant execute on function public.publish_scene(uuid,int,bigint),public.scene_snapshot(uuid) to authenticated;

-- Homologação V4
create or replace function public.invite_command(p_actor uuid,p_action text,p_character uuid,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  ticket mesa_private.invites%rowtype;
  target public.characters%rowtype;
  attempts integer;
  invalid constant jsonb := '{"error":"Convite indisponível. Peça um novo link ao Diretor."}';
begin
  if p_action in ('peek','redeem') then
    if not exists(select from auth.users where id=p_actor and (is_anonymous or email_confirmed_at is not null)) then
      return jsonb_build_object('error','Abra o convite em um perfil de jogador.');
    end if;
    insert into mesa_private.invite_limits as lim values(p_actor,now(),1)
      on conflict(user_id) do update set
        attempts=case when lim.since <= now()-interval '1 minute' then 1 else least(lim.attempts+1,1000) end,
        since=case when lim.since <= now()-interval '1 minute' then now() else lim.since end
      returning lim.attempts into attempts;
    if attempts>20 then return '{"error":"Aguarde um minuto antes de tentar novamente."}'; end if;
    select character_id into p_character from mesa_private.invites where digest=p_digest;
    if not found then return invalid; end if;
    select * into target from public.characters where id=p_character and archived_at is null for update;
    if not found then return invalid; end if;
    select * into ticket from mesa_private.invites where digest=p_digest for update;
    if ticket.revoked_at is not null or ticket.consumed_at is not null or ticket.expires_at<=clock_timestamp()
      then return invalid; end if;
    if exists(select from mesa_private.memberships where active and (user_id=p_actor or character_id=p_character))
      then return invalid; end if;
    if p_action='peek' then return jsonb_build_object('name',target.name); end if;
    insert into mesa_private.memberships(user_id,role,character_id) values(p_actor,'player',p_character)
      on conflict(user_id) do update set active=true, character_id=excluded.character_id,role='player'
      where not mesa_private.memberships.active and mesa_private.memberships.role='player';
    if not found then return invalid; end if;
    update mesa_private.invites set consumed_at=clock_timestamp() where digest=p_digest;
    update public.characters set updated_at=clock_timestamp() where id=p_character;
    return '{"ok":true}';
  end if;

  perform from mesa_private.memberships where user_id=p_actor and role='director' and active for share;
  if not found then raise insufficient_privilege; end if;
  select * into target from public.characters where id=p_character and archived_at is null for update;
  if not found then return '{"error":"Personagem indisponível."}'; end if;
  if p_action not in ('issue','replace','cancel','disconnect') or p_action is null then raise invalid_parameter_value; end if;
  if p_action='issue' and exists(select from mesa_private.memberships where active and character_id=p_character) then
    return '{"error":"Já existe um vínculo. Use Trocar dispositivo para substituí-lo."}';
  end if;
  update mesa_private.invites set revoked_at=now() where character_id=p_character and revoked_at is null and consumed_at is null;
  if p_action in ('replace','disconnect') then
    update mesa_private.memberships set active=false where character_id=p_character and active;
  end if;
  if p_action in ('issue','replace') then
    insert into mesa_private.invites(digest,character_id) values(p_digest,p_character);
  end if;
  update public.characters set updated_at=clock_timestamp() where id=p_character;
  return '{"ok":true}';
end $$;
create or replace function mesa_private.check_sheet(k text,v jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit icon'
    when 'advantage' then 'name effect used icon'
    when 'item' then 'name quantity effect icon'
    when 'experience' then 'name effect used type'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods icon'
    when 'condition' then 'name active effect'
    when 'shield' then 'armored loss maximum'
    else 'name capacity effect mods frequency used upgradeUsed' end;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,case when v->>'armored'='true' then 6 else 3 end);end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k in ('breathMax','adrenalineMax','heroMax','evolutionMax','_maximum') then
   return jsonb_typeof(v)='number' and v::text ~ '^[1-9][0-9]?$';
 end if;
 if k='_icon' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=24; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleMods','vehicleCapacity','cyberNotes','fashion','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k='limit' then 12 when k in ('breath','adrenaline','evolution','_loss') then 99 when k='hero' then 2147483647
  when k in ('bullets','speed') then 6
  when k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $$;
revoke all on function mesa_private.check_sheet(text,jsonb) from public,anon,authenticated;

create or replace function public.save_sheet(p_id uuid,p_field text,p_value jsonb,p_version int)
returns public.sheet_fields language plpgsql security definer set search_path='' as $$
declare rec public.sheet_fields; cap int; resource text;
begin
 perform from public.characters where id=p_id and archived_at is null for share;
 if not found then raise insufficient_privilege;end if;
 perform from mesa_private.memberships where user_id=auth.uid() and active and (role='director' or character_id=p_id) for share;
 if not found then raise insufficient_privilege;end if;
 if left(p_field,1)='_' or not coalesce(mesa_private.check_sheet(p_field,p_value),false) then raise exception 'Campo ou valor inválido' using errcode='22023'; end if;
 if p_field in ('breath','adrenaline','evolution','breathMax','adrenalineMax','evolutionMax') then
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,99));
  resource:=replace(p_field,'Max','');
  if p_field=resource then
   select (value::text)::int into cap from public.sheet_fields where character_id=p_id and field=resource||'Max';
   if p_value::text::int>coalesce(cap,case resource when 'breath' then 12 when 'adrenaline' then 6 else 3 end) then raise invalid_parameter_value;end if;
  else
   update public.sheet_fields set value=p_value,version=version+1 where character_id=p_id and field=resource and value>p_value;
  end if;
 end if;
 if p_version=0 and p_value is not null then
  insert into public.sheet_fields(character_id,field,value) values(p_id,p_field,p_value)
  on conflict do nothing returning * into rec;
 else
  update public.sheet_fields set value=p_value,version=version+1
  where character_id=p_id and field=p_field and version=p_version and value is not null returning * into rec;
 end if;
 if not found then raise exception 'Ficha alterada' using errcode='40001';end if;
 return rec;
end $$;

create table if not exists mesa_private.import_receipts(
 actor uuid, request uuid, character_id uuid references public.characters, primary key(actor,request)
);
revoke all on mesa_private.import_receipts from public,anon,authenticated;
create or replace function public.restore_sheet(p_request uuid,p_backup jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare cid uuid; item record; fields jsonb:=p_backup->'fields';
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for update;
 if not found then raise insufficient_privilege;end if;
 select character_id into cid from mesa_private.import_receipts where actor=auth.uid() and request=p_request;
 if found then return cid;end if;
 if p_backup->>'format' is distinct from 'mnemosyne-ficha-v1' or jsonb_typeof(p_backup->'name') is distinct from 'string'
 or length(trim(p_backup->>'name')) not between 1 and 100 or jsonb_typeof(fields) is distinct from 'object' or fields='{}'
 or octet_length(p_backup::text)>5000000 then raise invalid_parameter_value;end if;
 insert into public.characters(name) values(left(trim(p_backup->>'name'),86)||' · Recuperada') returning id into cid;
 for item in select * from jsonb_each(fields) order by case when right(key,3)='Max' then 0 else 1 end loop
   perform public.save_sheet(cid,item.key,item.value,0);
 end loop;
 insert into mesa_private.import_receipts values(auth.uid(),p_request,cid);
 return cid;
end $$;
revoke all on function public.restore_sheet(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.restore_sheet(uuid,jsonb) to authenticated;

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

-- Update the existing validator and projection without rewriting stored drafts or live state.
create or replace function mesa_private.check_network(m jsonb)
returns void language plpgsql immutable set search_path='' as $$
declare n jsonb; e jsonb; ids uuid[]; k text; links text[]:='{}'; pair text; edge_ids uuid[]:='{}';
begin
 if jsonb_typeof(m->'nodes') is distinct from 'array' or jsonb_typeof(m->'edges') is distinct from 'array'
 or jsonb_typeof(m->'runners') is distinct from 'array' then raise invalid_parameter_value;end if;
 select array_agg((x->>'id')::uuid) into ids from jsonb_array_elements(m->'nodes') x;
 if cardinality(ids)<>(select count(distinct u) from unnest(ids) u) then raise invalid_parameter_value;end if;
 for n in select value from jsonb_array_elements(m->'nodes') loop
  if (n->>'id')::uuid::text is distinct from n->>'id' or (n->>'id') is null
    or jsonb_typeof(n->'visible') is distinct from 'boolean'
    or jsonb_typeof(n->'x') is distinct from 'number' or jsonb_typeof(n->'y') is distinct from 'number'
    or abs((n->>'x')::numeric)>10000000 or abs((n->>'y')::numeric)>10000000
    or not coalesce(n->>'type' in ('entry','firewall','ice','device','file','node'),false)
    or not coalesce(n->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(n->'name') is distinct from 'string' or length(trim(n->>'name')) not between 1 and 160
    then raise invalid_parameter_value;end if;
  foreach k in array array['description','defense','effect','status','attack','breath'] loop
   if n ? k and (jsonb_typeof(n->k)<>'string' or length(n->>k)>4000) then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 for e in select value from jsonb_array_elements(m->'edges') loop
  pair:=least(e->>'source',e->>'target')||greatest(e->>'source',e->>'target');
  if not coalesce((e->>'source')::uuid=any(ids) and (e->>'target')::uuid=any(ids),false)
    or e->>'source'=e->>'target' or (e->>'source')::uuid::text<>e->>'source' or (e->>'target')::uuid::text<>e->>'target'
    or (e->>'id') is null or (e->>'id')::uuid=any(edge_ids) or pair=any(links)
    or not coalesce(e->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(e->'label') is distinct from 'string' or length(e->>'label')>160 then raise invalid_parameter_value; end if;
  edge_ids:=array_append(edge_ids,(e->>'id')::uuid);links:=array_append(links,pair);
 end loop;
end $$;

-- Accessible means one visible edge away from an entry or a manually released node.
create or replace function mesa_private.network_view(m jsonb,admin boolean,actor uuid,keep_live boolean)
returns jsonb language sql stable set search_path='' as $$
 with nodes as materialized (
  select n,ord,n->>'id' id,(n->>'visible')::boolean visible,
   case when n->>'type'='entry' then true else coalesce(s.hacked,false) end opened,
   coalesce(s.status,n->>'status','') status,coalesce(s.version,1) version
  from jsonb_array_elements(m->'nodes') with ordinality t(n,ord)
  left join mesa_private.network_state s on keep_live and s.module_id=(m->>'id')::uuid and s.node_id=(n->>'id')::uuid
  where admin or (n->>'visible')::boolean
 ), links as materialized (
  select e,t.ord,a.id a,b.id b,a.opened and a.visible a_open,b.opened and b.visible b_open
  from jsonb_array_elements(m->'edges') with ordinality t(e,ord)
  join nodes a on a.id=e->>'source' join nodes b on b.id=e->>'target'
 ), reachable as (
  select a id from links where b_open union select b from links where a_open
 )
 select jsonb_build_object('control',admin or coalesce((m->'runners') ? actor::text,false),
 'nodes',coalesce((select jsonb_agg(jsonb_build_object(
 'id',id,'name',n->'name','type',n->'type','visible',visible,'color',n->'color','x',n->'x','y',n->'y',
 'defense',n->'defense','description',n->'description','effect',n->'effect',
 'attack',case when n->>'type'='ice' then n->'attack' end,
 'breath',case when n->>'type'='ice' then n->'breath' end,
 'status',status,'version',version,'access',case when n->>'type'='entry' then 'entry' when opened then 'hacked'
 when id in (select id from reachable) then 'available' else 'locked' end) order by ord) from nodes),'[]'),
 'edges',coalesce((select jsonb_agg(jsonb_build_object('id',e->'id','source',a,'target',b,'color',e->'color','label',e->'label') order by ord) from links),'[]'))
$$;

create or replace function public.save_scene(p_id uuid,p_version int,p_name text,p_notes text,p_modules jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m ? 'abilities' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'abilities')<>'array' then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(m->'abilities') a where jsonb_typeof(a->'name') is distinct from 'string'
      or jsonb_typeof(a->'effect') is distinct from 'string' or length(a->>'name')>160 or length(a->>'effect')>20000)
      then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $$;
create or replace function mesa_private.scene_view(p_name text,p_modules jsonb,p_director boolean,p_character uuid,p_keep boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $$;

create or replace function mesa_private.check_sheet(k text,v jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit icon'
    when 'advantage' then 'name effect used icon'
    when 'item' then 'name quantity effect icon'
    when 'experience' then 'name effect used type'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods icon'
    when 'condition' then 'name active effect'
    when 'shield' then 'armored loss maximum'
    else 'name capacity effect mods frequency used upgradeUsed' end;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,case when v->>'armored'='true' then 6 else 3 end);end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k in ('breathMax','adrenalineMax','heroMax','evolutionMax','_maximum') then
   return jsonb_typeof(v)='number' and v::text ~ '^[1-9][0-9]?$';
 end if;
 -- Both legacy texts may contain 20,000 characters each.
 if k='annotations' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=42000; end if;
 if k='_icon' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=24; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleMods','vehicleCapacity','cyberNotes','fashion','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k='limit' then 12 when k in ('breath','adrenaline','evolution','_loss') then 99 when k='hero' then 2147483647
  when k in ('bullets','speed') then 6
  when k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $$;
revoke all on function mesa_private.check_sheet(text,jsonb) from public,anon,authenticated;

create or replace function mesa_private.check_sheet(k text,v jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit icon'
    when 'advantage' then 'name effect used icon color'
    when 'item' then 'name quantity effect icon stored'
    when 'experience' then 'name effect used type'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods icon'
    when 'condition' then 'name active effect'
    when 'shield' then 'armored loss maximum'
    else 'name capacity effect mods frequency used upgradeUsed' end;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,case when v->>'armored'='true' then 6 else 3 end);end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k in ('breathMax','adrenalineMax','heroMax','evolutionMax','_maximum') then
   return jsonb_typeof(v)='number' and v::text ~ '^[1-9][0-9]?$';
 end if;
 -- Both legacy texts may contain 20,000 characters each.
 if k in ('_stored','vehicleHidden','deckHidden') then return jsonb_typeof(v)='boolean'; end if;
 if k='_color' then return jsonb_typeof(v)='string' and v#>>'{}' in ('Violeta','Turquesa','Ouro','Rosa','Verde','Azul');end if;
 if k in ('annotations','cyberAnnotations') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=42000; end if;
 if k='_icon' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=24; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleMods','vehicleCapacity','cyberNotes','fashion','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k='limit' then 12 when k in ('breath','adrenaline','evolution','_loss') then 99 when k='hero' then 2147483647
  when k in ('bullets','speed') then 6
  when k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $$;
revoke all on function mesa_private.check_sheet(text,jsonb) from public,anon,authenticated;

alter table mesa_private.network_state add column if not exists access_mode text check(access_mode in ('available','locked'));
alter table mesa_private.network_state add column if not exists marks jsonb not null default '{}';

-- Update the existing validator and projection without rewriting stored drafts or live state.
create or replace function mesa_private.check_network(m jsonb)
returns void language plpgsql immutable set search_path='' as $$
declare n jsonb; e jsonb; ids uuid[]; k text; links text[]:='{}'; pair text; edge_ids uuid[]:='{}';
begin
 if jsonb_typeof(m->'nodes') is distinct from 'array' or jsonb_typeof(m->'edges') is distinct from 'array'
 or jsonb_typeof(m->'runners') is distinct from 'array' then raise invalid_parameter_value;end if;
 select array_agg((x->>'id')::uuid) into ids from jsonb_array_elements(m->'nodes') x;
 if cardinality(ids)<>(select count(distinct u) from unnest(ids) u) then raise invalid_parameter_value;end if;
 for n in select value from jsonb_array_elements(m->'nodes') loop
  if (n->>'id')::uuid::text is distinct from n->>'id' or (n->>'id') is null
    or jsonb_typeof(n->'visible') is distinct from 'boolean'
    or jsonb_typeof(n->'x') is distinct from 'number' or jsonb_typeof(n->'y') is distinct from 'number'
    or abs((n->>'x')::numeric)>10000000 or abs((n->>'y')::numeric)>10000000
    or not coalesce(n->>'type' in ('entry','firewall','ice','device','file','node'),false)
    or not coalesce(n->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(n->'name') is distinct from 'string' or length(trim(n->>'name')) not between 1 and 160
    then raise invalid_parameter_value;end if;
  if n ? 'annotations' and (jsonb_typeof(n->'annotations')<>'string' or length(n->>'annotations')>8100) then raise invalid_parameter_value;end if;
  foreach k in array array['width','height','health'] loop
   if n ? k and (jsonb_typeof(n->k)<>'number' or (n->>k)!~'^[0-9]{1,4}$' or (n->>k)::int not between
     (case k when 'width' then 180 when 'height' then 120 else 1 end) and (case when k='health' then 99 else 1200 end))
   then raise invalid_parameter_value;end if;
  end loop;
  if n ? 'controls' then
    if jsonb_typeof(n->'controls')<>'array' or jsonb_array_length(n->'controls')>40 then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(n->'controls') c where
     jsonb_typeof(c->'id') is distinct from 'string' or (c->>'id')::uuid::text<>c->>'id'
     or jsonb_typeof(c->'label') is distinct from 'string' or length(c->>'label')>80
     or jsonb_typeof(c->'max') is distinct from 'number' or (c->>'max')!~'^[1-9][0-9]?$'
     or c-array['id','label','max']<>'{}'::jsonb)
    or (select count(distinct c->>'id') from jsonb_array_elements(n->'controls') c)<>jsonb_array_length(n->'controls')
    then raise invalid_parameter_value;end if;
  end if;
  foreach k in array array['description','defense','effect','status','attack','breath'] loop
   if n ? k and (jsonb_typeof(n->k)<>'string' or length(n->>k)>4000) then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 for e in select value from jsonb_array_elements(m->'edges') loop
  pair:=least(e->>'source',e->>'target')||greatest(e->>'source',e->>'target');
  if not coalesce((e->>'source')::uuid=any(ids) and (e->>'target')::uuid=any(ids),false)
    or e->>'source'=e->>'target' or (e->>'source')::uuid::text<>e->>'source' or (e->>'target')::uuid::text<>e->>'target'
    or (e->>'id') is null or (e->>'id')::uuid=any(edge_ids) or pair=any(links)
    or not coalesce(e->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(e->'label') is distinct from 'string' or length(e->>'label')>160 then raise invalid_parameter_value; end if;
  edge_ids:=array_append(edge_ids,(e->>'id')::uuid);links:=array_append(links,pair);
 end loop;
end $$;

-- Accessible means one visible edge away from an entry or a manually released node.
create or replace function mesa_private.network_view(m jsonb,admin boolean,actor uuid,keep_live boolean)
returns jsonb language sql stable set search_path='' as $$
 with nodes as materialized (
  select n,ord,n->>'id' id,(n->>'visible')::boolean visible,
   case when n->>'type'='entry' then true else coalesce(s.hacked,false) end opened,
   s.access_mode,s.marks,coalesce(s.status,n->>'status','') status,coalesce(s.version,1) version
  from jsonb_array_elements(m->'nodes') with ordinality t(n,ord)
  left join mesa_private.network_state s on keep_live and s.module_id=(m->>'id')::uuid and s.node_id=(n->>'id')::uuid
  where admin or (n->>'visible')::boolean
 ), links as materialized (
  select e,t.ord,a.id a,b.id b,a.opened and a.visible a_open,b.opened and b.visible b_open
  from jsonb_array_elements(m->'edges') with ordinality t(e,ord)
  join nodes a on a.id=e->>'source' join nodes b on b.id=e->>'target'
 ), reachable as (
  select a id from links where b_open union select b from links where a_open
 )
 select jsonb_build_object('control',admin or coalesce((m->'runners') ? actor::text,false),
 'nodes',coalesce((select jsonb_agg(jsonb_build_object(
 'id',id,'name',n->'name','type',n->'type','visible',visible,'color',n->'color','x',n->'x','y',n->'y',
 'defense',n->'defense','description',n->'description','effect',n->'effect',
 'attack',case when n->>'type'='ice' then n->'attack' end,
 'breath',case when n->>'type'='ice' then n->'breath' end,
 'annotations',n->'annotations','width',n->'width','height',n->'height','health',n->'health',
 'controls',n->'controls','override',access_mode,
 'marks', (select jsonb_object_agg(k,v) from jsonb_each(marks) m(k,v) where
    (n->>'type'='ice' and k in ('health','alert')) or exists(select from jsonb_array_elements(n->'controls') c where c->>'id'=k)),
 'status',status,'version',version,'access',case when n->>'type'='entry' then 'entry' when opened then 'hacked'
 when access_mode is not null then access_mode when id in (select id from reachable) then 'available' else 'locked' end) order by ord) from nodes),'[]'),
 'edges',coalesce((select jsonb_agg(jsonb_build_object('id',e->'id','source',a,'target',b,'color',e->'color','label',e->'label') order by ord) from links),'[]'))
$$;

create or replace function public.set_node_control(p_revision int,p_module uuid,p_node uuid,p_version int,p_key text,p_value int)
returns void language plpgsql security definer set search_path='' as $$
declare a mesa_private.memberships; m jsonb; n jsonb; admin boolean; cap int;
begin
 select * into a from mesa_private.memberships where user_id=auth.uid() and active for share;
 if not found then raise insufficient_privilege;end if;
 admin:=a.role='director';
 perform from public.scene_signal where revision=p_revision for update;
 if not found then raise exception 'A cena mudou.' using errcode='40001';end if;
 select x into m from mesa_private.active_scene l cross join lateral jsonb_array_elements(l.modules) x
 where x->>'kind'='net' and x->>'id'=p_module::text;
 if m is null or (not admin and not coalesce(mesa_private.scene_shows(m,'name') and (m->'runners') ? a.character_id::text,false)) then raise insufficient_privilege;end if;
 select x into n from jsonb_array_elements(mesa_private.network_view(m,admin,a.character_id,true)->'nodes') x where x->>'id'=p_node::text;
 if n is null or p_key is null or p_value is null then raise insufficient_privilege;end if;
 if p_key in ('locked','available','auto','hacked') then
   if n->>'access'='entry' or (not admin and (p_key in ('locked','available') or
       (p_key='auto' and n->>'access'<>'hacked') or (p_key='hacked' and n->>'access'<>'available'))) then raise insufficient_privilege;end if;
   update mesa_private.network_state set hacked=p_key='hacked',access_mode=case when p_key in ('locked','available') then p_key end,version=version+1
   where module_id=p_module and node_id=p_node and version=p_version;
 else
   if n->>'type'='ice' and p_key in ('health','alert') then
     cap:=case when p_key='alert' then 1 when n->>'health' is not null then (n->>'health')::int
       when n->>'breath' ~ '^[1-9][0-9]?$' then (n->>'breath')::int end;
   else select (c->>'max')::int into cap from jsonb_array_elements(n->'controls') c where c->>'id'=p_key;end if;
   if cap is null or p_value not between 0 and cap then raise invalid_parameter_value;end if;
   update mesa_private.network_state set marks=jsonb_set(marks,array[p_key],to_jsonb(p_value)),version=version+1
   where module_id=p_module and node_id=p_node and version=p_version;
 end if;
 if not found then raise exception 'O nó mudou. Confira a rede.' using errcode='40001';end if;
 update public.scene_signal set seq=seq+1 where singleton;
end $$;
revoke all on function public.set_node_control(int,uuid,uuid,int,text,int) from public,anon,authenticated;
grant execute on function public.set_node_control(int,uuid,uuid,int,text,int) to authenticated;

-- The live scene requires explicit confirmation against its current sequence.
create or replace function public.delete_scene(p_id uuid,p_version int,p_live_seq bigint)
returns void language plpgsql security definer set search_path='' as $$
declare current_seq bigint; live mesa_private.active_scene;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 select seq into strict current_seq from public.scene_signal where singleton for update;
 perform from mesa_private.scene_drafts where id=p_id and version=p_version for update;
 if not found then raise exception 'A cena mudou ou já foi excluída. Confira a biblioteca.' using errcode='40001';end if;
 select * into live from mesa_private.active_scene where source=p_id;
 if (found and p_live_seq is distinct from current_seq) or (not found and p_live_seq is not null) then
   raise exception 'A cena em jogo mudou. Confira a mesa antes de excluir.' using errcode='40001';
 end if;
 if live.source is not null then
   delete from mesa_private.network_state where module_id in (select (m->>'id')::uuid from jsonb_array_elements(live.modules) m);
   delete from mesa_private.scene_states where module_id in (select (m->>'id')::uuid from jsonb_array_elements(live.modules) m);
   delete from mesa_private.active_scene where source=p_id;
   update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
 end if;
 delete from mesa_private.scene_drafts where id=p_id and version=p_version;
end $$;
revoke all on function public.delete_scene(uuid,int,bigint) from public,anon,authenticated;
grant execute on function public.delete_scene(uuid,int,bigint) to authenticated;

create or replace function mesa_private.check_sheet(k text,v jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit icon'
    when 'advantage' then 'name effect used icon color'
    when 'item' then 'name quantity effect icon stored'
    when 'experience' then 'name effect used type icon'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods icon'
    when 'condition' then 'name active effect icon'
    when 'shield' then 'armored loss maximum'
    else 'name capacity effect mods frequency used upgradeUsed icon' end;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,case when v->>'armored'='true' then 6 else 3 end);end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k in ('breathMax','adrenalineMax','heroMax','evolutionMax','_maximum') then
   return jsonb_typeof(v)='number' and v::text ~ '^[1-9][0-9]?$';
 end if;
 -- Both legacy texts may contain 20,000 characters each.
 if k in ('_stored','vehicleHidden','deckHidden') then return jsonb_typeof(v)='boolean'; end if;
 if k='_color' then return jsonb_typeof(v)='string' and v#>>'{}' in ('Violeta','Turquesa','Ouro','Rosa','Verde','Azul');end if;
 if k in ('annotations','cyberAnnotations') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=42000; end if;
 if k='portrait' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=240000 and (v#>>'{}'='' or v#>>'{}' ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$');end if;
 if k in ('vehicleIcon','_icon') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=24; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleMods','vehicleCapacity','cyberNotes','fashion','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k='limit' then 12 when k in ('breath','adrenaline','evolution','_loss') then 99 when k='hero' then 2147483647
  when k in ('bullets','speed') then 6
  when k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $$;
revoke all on function mesa_private.check_sheet(text,jsonb) from public,anon,authenticated;
create or replace function mesa_private.scene_view(p_name text,p_modules jsonb,p_director boolean,p_character uuid,p_keep boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $$;
create or replace function mesa_private.check_network(m jsonb)
returns void language plpgsql immutable set search_path='' as $$
declare n jsonb; e jsonb; ids uuid[]; k text; links text[]:='{}'; pair text; edge_ids uuid[]:='{}';
begin
 if jsonb_typeof(m->'nodes') is distinct from 'array' or jsonb_typeof(m->'edges') is distinct from 'array'
 or jsonb_typeof(m->'runners') is distinct from 'array' then raise invalid_parameter_value;end if;
 select array_agg((x->>'id')::uuid) into ids from jsonb_array_elements(m->'nodes') x;
 if cardinality(ids)<>(select count(distinct u) from unnest(ids) u) then raise invalid_parameter_value;end if;
 for n in select value from jsonb_array_elements(m->'nodes') loop
  if (n->>'id')::uuid::text is distinct from n->>'id' or (n->>'id') is null
    or jsonb_typeof(n->'visible') is distinct from 'boolean'
    or jsonb_typeof(n->'x') is distinct from 'number' or jsonb_typeof(n->'y') is distinct from 'number'
    or abs((n->>'x')::numeric)>10000000 or abs((n->>'y')::numeric)>10000000
    or not coalesce(n->>'type' in ('entry','firewall','ice','device','file','node'),false)
    or not coalesce(n->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(n->'name') is distinct from 'string' or length(trim(n->>'name')) not between 1 and 160
    then raise invalid_parameter_value;end if;
  if n ? 'icon' and (jsonb_typeof(n->'icon')<>'string' or n->>'icon' !~ '^(gi[0-9]{1,5})?$') then raise invalid_parameter_value;end if;
  if n ? 'annotations' and (jsonb_typeof(n->'annotations')<>'string' or length(n->>'annotations')>8100) then raise invalid_parameter_value;end if;
  foreach k in array array['width','height','health'] loop
   if n ? k and (jsonb_typeof(n->k)<>'number' or (n->>k)!~'^[0-9]{1,4}$' or (n->>k)::int not between
     (case k when 'width' then 180 when 'height' then 120 else 1 end) and (case when k='health' then 99 else 1200 end))
   then raise invalid_parameter_value;end if;
  end loop;
  if n ? 'controls' then
    if jsonb_typeof(n->'controls')<>'array' or jsonb_array_length(n->'controls')>40 then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(n->'controls') c where
     jsonb_typeof(c->'id') is distinct from 'string' or (c->>'id')::uuid::text<>c->>'id'
     or jsonb_typeof(c->'label') is distinct from 'string' or length(c->>'label')>80
     or jsonb_typeof(c->'max') is distinct from 'number' or (c->>'max')!~'^[1-9][0-9]?$'
     or c-array['id','label','max']<>'{}'::jsonb)
    or (select count(distinct c->>'id') from jsonb_array_elements(n->'controls') c)<>jsonb_array_length(n->'controls')
    then raise invalid_parameter_value;end if;
  end if;
  foreach k in array array['description','defense','effect','status','attack','breath'] loop
   if n ? k and (jsonb_typeof(n->k)<>'string' or length(n->>k)>4000) then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 for e in select value from jsonb_array_elements(m->'edges') loop
  pair:=least(e->>'source',e->>'target')||greatest(e->>'source',e->>'target');
  if not coalesce((e->>'source')::uuid=any(ids) and (e->>'target')::uuid=any(ids),false)
    or e->>'source'=e->>'target' or (e->>'source')::uuid::text<>e->>'source' or (e->>'target')::uuid::text<>e->>'target'
    or (e->>'id') is null or (e->>'id')::uuid=any(edge_ids) or pair=any(links)
    or not coalesce(e->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(e->'label') is distinct from 'string' or length(e->>'label')>160 then raise invalid_parameter_value; end if;
  edge_ids:=array_append(edge_ids,(e->>'id')::uuid);links:=array_append(links,pair);
 end loop;
end $$;

-- Accessible means one visible edge away from an entry or a manually released node.
create or replace function mesa_private.network_view(m jsonb,admin boolean,actor uuid,keep_live boolean)
returns jsonb language sql stable set search_path='' as $$
 with nodes as materialized (
  select n,ord,n->>'id' id,(n->>'visible')::boolean visible,
   case when n->>'type'='entry' then true else coalesce(s.hacked,false) end opened,
   s.access_mode,s.marks,coalesce(s.status,n->>'status','') status,coalesce(s.version,1) version
  from jsonb_array_elements(m->'nodes') with ordinality t(n,ord)
  left join mesa_private.network_state s on keep_live and s.module_id=(m->>'id')::uuid and s.node_id=(n->>'id')::uuid
  where admin or (n->>'visible')::boolean
 ), links as materialized (
  select e,t.ord,a.id a,b.id b,a.opened and a.visible a_open,b.opened and b.visible b_open
  from jsonb_array_elements(m->'edges') with ordinality t(e,ord)
  join nodes a on a.id=e->>'source' join nodes b on b.id=e->>'target'
 ), reachable as (
  select a id from links where b_open union select b from links where a_open
 )
 select jsonb_build_object('control',admin or coalesce((m->'runners') ? actor::text,false),
 'nodes',coalesce((select jsonb_agg(jsonb_build_object(
 'id',id,'icon',n->'icon','name',n->'name','type',n->'type','visible',visible,'color',n->'color','x',n->'x','y',n->'y',
 'defense',n->'defense','description',n->'description','effect',n->'effect',
 'attack',case when n->>'type'='ice' then n->'attack' end,
 'breath',case when n->>'type'='ice' then n->'breath' end,
 'annotations',n->'annotations','width',n->'width','height',n->'height','health',n->'health',
 'controls',n->'controls','override',access_mode,
 'marks', (select jsonb_object_agg(k,v) from jsonb_each(marks) m(k,v) where
    (n->>'type'='ice' and k in ('health','alert')) or exists(select from jsonb_array_elements(n->'controls') c where c->>'id'=k)),
 'status',status,'version',version,'access',case when n->>'type'='entry' then 'entry' when opened then 'hacked'
 when access_mode is not null then access_mode when id in (select id from reachable) then 'available' else 'locked' end) order by ord) from nodes),'[]'),
 'edges',coalesce((select jsonb_agg(jsonb_build_object('id',e->'id','source',a,'target',b,'color',e->'color','label',e->'label') order by ord) from links),'[]'))
$$;

create or replace function mesa_private.check_sheet(k text,v jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(melee|contact|companion|weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'melee' then 'name effect mods icon'
    when 'contact' then 'name bond aid flaw icon'
    when 'companion' then 'name bond aid flaw icon specialty stat0 stat1 stat2 stat3 stat4 maximum loss'
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit icon'
    when 'advantage' then 'name effect used icon color'
    when 'item' then 'name quantity effect icon stored'
    when 'experience' then 'name effect used type icon'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods icon'
    when 'condition' then 'name active effect icon'
    when 'shield' then 'armored loss maximum'
    else 'name capacity effect mods frequency used upgradeUsed icon' end;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='companion' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,3);end if;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,case when v->>'armored'='true' then 6 else 3 end);end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k in ('breathMax','adrenalineMax','heroMax','evolutionMax','_maximum') then
   return jsonb_typeof(v)='number' and v::text ~ '^[1-9][0-9]?$';
 end if;
 -- Both legacy texts may contain 20,000 characters each.
 if k in ('_stored','vehicleHidden','deckHidden') then return jsonb_typeof(v)='boolean'; end if;
 if k='_color' then return jsonb_typeof(v)='string' and v#>>'{}' in ('Violeta','Turquesa','Ouro','Rosa','Verde','Azul');end if;
 if k in ('annotations','cyberAnnotations') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=42000; end if;
 if k='vehicleSpeed' then return v='""'::jsonb or (jsonb_typeof(v)='number' and v::text ~ '^[0-6]$');end if;
 if k ~ '^_stat[0-4]$' then return jsonb_typeof(v)='number' and v::text ~ '^[0-3]$';end if;
 if k='portrait' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=240000 and (v#>>'{}'='' or v#>>'{}' ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$');end if;
 if k in ('vehicleIcon','_icon') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=24; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleMods','vehicleCapacity','cyberNotes','fashion','_bond','_aid','_flaw','_specialty','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k='limit' then 12 when k in ('breath','adrenaline','evolution','_loss') then 99 when k='hero' then 2147483647
  when k in ('bullets','speed') then 6
  when k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $$;
revoke all on function mesa_private.check_sheet(text,jsonb) from public,anon,authenticated;
create or replace function mesa_private.scene_fields(kind text) returns text[] language sql immutable set search_path='' as $$
 select case kind when 'npc' then array['breath'] when 'companion' then array[]::text[] when 'net' then array['trace'] when 'chase' then array['progress','speed'] when 'enemy' then array['breath','status'] when 'hack' then array['status'] end
$$;
create or replace function mesa_private.scene_limit(m jsonb,k text) returns int language sql immutable set search_path='' as $$
 select case k when 'trace' then 6 when 'progress' then (m->>'goal')::int when 'speed' then 6 when 'breath' then (m->>'capacity')::int end
$$;
create or replace function public.save_scene(p_id uuid,p_version int,p_name text,p_notes text,p_modules jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m->>'kind'='npc' then
    if m->'capacity' is distinct from '3'::jsonb or jsonb_typeof(m->'traits') is distinct from 'object'
    or (m->'traits')-array['stat0','stat1','stat2','stat3','stat4'] <> '{}'::jsonb
    or exists(select from generate_series(0,4) i where not coalesce(mesa_private.check_sheet('_stat'||i,m->'traits'->('stat'||i)),false))
    then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='companion' and (m->>'owner' is null or jsonb_typeof(m->'ref') is distinct from 'string'
     or not (m->>'ref' ~ '^companion:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) then raise invalid_parameter_value;end if;
  if m->>'owner' is not null and (m->>'kind' not in ('companion','chase') or (m->>'owner')::uuid::text<>m->>'owner') then raise invalid_parameter_value;end if;

  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m ? 'abilities' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'abilities')<>'array' then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(m->'abilities') a where jsonb_typeof(a->'name') is distinct from 'string'
      or jsonb_typeof(a->'effect') is distinct from 'string' or length(a->>'name')>160 or length(a->>'effect')>20000)
      then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $$;
create or replace function mesa_private.scene_view(p_name text,p_modules jsonb,p_director boolean,p_character uuid,p_keep boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $$;
create or replace function mesa_private.has_vehicle(p_owner uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select from public.characters c join public.sheet_fields f on f.character_id=c.id
  where c.id=p_owner and c.archived_at is null and f.field in ('vehicle','vehicleType','vehicleIcon','vehicleMods','vehicleCapacity','speed','shield')
    and f.value not in ('""'::jsonb,'{}'::jsonb,'0'::jsonb))
  and not exists(select from public.sheet_fields where character_id=p_owner and field='vehicleHidden' and value='true'::jsonb)
$$;
revoke all on function mesa_private.has_vehicle(uuid) from public,anon,authenticated;
create or replace function public.change_scene_state(p_revision int,p_module uuid,p_field text,p_value jsonb,p_version int)
returns void language plpgsql security definer set search_path='' as $$
declare actor mesa_private.memberships; m jsonb;
begin
 select * into actor from mesa_private.memberships where user_id=auth.uid() and active for share;
 if not found then raise insufficient_privilege;end if;
 perform from public.scene_signal where revision=p_revision for update;
 if not found then raise exception 'A cena mudou.' using errcode='40001';end if;
 select x into m from mesa_private.active_scene l cross join lateral jsonb_array_elements(l.modules) x where (x->>'id')::uuid=p_module;
 if m is null or not coalesce(p_field=any(mesa_private.scene_fields(m->>'kind')),false) then raise insufficient_privilege;end if;
 if actor.role<>'director' and not coalesce(mesa_private.scene_shows(m,'name') and mesa_private.scene_shows(m,p_field)
   and ((m->'allow'->p_field) ? actor.character_id::text),false) then raise insufficient_privilege;end if;
 perform mesa_private.check_scene_value(m,p_field,p_value);
 if p_field='speed' and m->>'kind'='chase' and m->>'owner' is not null then
   perform from public.characters where id=(m->>'owner')::uuid and mesa_private.has_vehicle(id) for share;
   if not found then raise insufficient_privilege;end if;
   if p_version=0 then
     insert into public.sheet_fields(character_id,field,value) values((m->>'owner')::uuid,'vehicleSpeed',p_value) on conflict do nothing;
   else
     update public.sheet_fields set value=p_value,version=version+1 where character_id=(m->>'owner')::uuid and field='vehicleSpeed' and version=p_version;
   end if;
 else
   update mesa_private.scene_states set value=p_value,version=version+1 where module_id=p_module and field=p_field and version=p_version;
 end if;
 if not found then raise exception 'Estado alterado. Confira o valor da mesa.' using errcode='40001';end if;
 update public.scene_signal set seq=seq+1 where singleton;
end $$;

-- Add only the requested ally. Never publish unrelated edits in the draft.
create or replace function public.add_scene_ally(p_revision int,p_module jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare d mesa_private.scene_drafts; live mesa_private.active_scene;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege;end if;
 perform from public.scene_signal where revision=p_revision for update;
 if not found then raise exception 'A cena mudou. Confira a mesa.' using errcode='40001';end if;
 select * into strict live from mesa_private.active_scene where singleton for update;
 select * into strict d from mesa_private.scene_drafts where id=live.source for update;
 if not coalesce(p_module->>'kind' in ('npc','companion'),false) or exists(
    select from jsonb_array_elements(live.modules) x where x->>'id'=p_module->>'id' or
    (p_module->>'kind'='companion' and x->>'kind'='companion' and x->>'owner'=p_module->>'owner' and x->>'ref'=p_module->>'ref'))
 then raise exception 'Aliado já presente ou inválido.' using errcode='40001';end if;
 if p_module->>'kind'='companion' and not exists(select from public.sheet_fields f join public.characters c on c.id=f.character_id
  where f.character_id=(p_module->>'owner')::uuid and f.field=p_module->>'ref' and f.value is not null and c.archived_at is null)
 then raise exception 'Companheiro indisponível.' using errcode='40001';end if;
 perform public.save_scene(d.id,d.version,d.name,d.notes,d.modules||jsonb_build_array(p_module));
 if p_module->>'kind'='npc' then
   insert into mesa_private.scene_states(module_id,field,value) values((p_module->>'id')::uuid,'breath',p_module->'initial'->'breath');
 end if;
 update mesa_private.active_scene set modules=modules||jsonb_build_array(p_module) where singleton;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;
revoke all on function public.add_scene_ally(int,jsonb) from public,anon,authenticated;
grant execute on function public.add_scene_ally(int,jsonb) to authenticated;

-- Update the same link in the live scene and in its draft without changing unrelated modules.
create or replace function public.link_chase_vehicle(p_revision int,p_module uuid,p_owner uuid)
returns void language plpgsql security definer set search_path='' as $$
declare live mesa_private.active_scene; d mesa_private.scene_drafts; idx int; draft_idx int; m jsonb; vehicle jsonb;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege;end if;
 perform from public.scene_signal where revision=p_revision for update;
 if not found then raise exception 'A cena mudou. Confira a mesa.' using errcode='40001';end if;
 select * into strict live from mesa_private.active_scene where singleton for update;
 select * into strict d from mesa_private.scene_drafts where id=live.source for update;
 select pos-1,x into idx,m from jsonb_array_elements(live.modules) with ordinality t(x,pos) where x->>'kind'='chase' and x->>'id'=p_module::text;
 select pos-1 into draft_idx from jsonb_array_elements(d.modules) with ordinality t(x,pos) where x->>'kind'='chase' and x->>'id'=p_module::text;
 if idx is null or draft_idx is null or (d.modules->draft_idx->>'owner') is distinct from (m->>'owner') then
  raise exception 'A perseguição mudou no rascunho. Revise antes de vincular.' using errcode='40001';end if;
 if p_owner is not null and not mesa_private.has_vehicle(p_owner) then raise exception 'Veículo indisponível.' using errcode='40001';end if;
 vehicle:=case when p_owner is null then '{}'::jsonb else jsonb_build_object('owner',p_owner) end;
 update mesa_private.active_scene set modules=jsonb_set(modules,array[idx::text],(m-'owner')||vehicle) where singleton;
 update mesa_private.scene_drafts set modules=jsonb_set(modules,array[draft_idx::text],((modules->draft_idx)-'owner')||vehicle),
    version=version+1,saved_at=clock_timestamp() where id=d.id;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;
revoke all on function public.link_chase_vehicle(int,uuid,uuid) from public,anon,authenticated;
grant execute on function public.link_chase_vehicle(int,uuid,uuid) to authenticated;

create or replace function mesa_private.check_sheet(k text,v jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(melee|contact|companion|weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'melee' then 'name effect mods icon'
    when 'contact' then 'name bond aid flaw icon'
    when 'companion' then 'name bond aid flaw icon specialty stat0 stat1 stat2 stat3 stat4 maximum loss'
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit icon'
    when 'advantage' then 'name effect used icon color'
    when 'item' then 'name quantity effect icon stored'
    when 'experience' then 'name effect used type icon'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods icon'
    when 'condition' then 'name active effect icon'
    when 'shield' then 'armored loss maximum'
    else 'name capacity effect mods frequency used upgradeUsed icon' end;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='companion' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,3);end if;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,case when v->>'armored'='true' then 6 else 3 end);end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k in ('breathMax','adrenalineMax','heroMax','evolutionMax','_maximum') then
   return jsonb_typeof(v)='number' and v::text ~ '^[1-9][0-9]?$';
 end if;
 -- Both legacy texts may contain 20,000 characters each.
 if k in ('_stored','vehicleHidden','deckHidden') then return jsonb_typeof(v)='boolean'; end if;
 if k='_color' then return jsonb_typeof(v)='string' and v#>>'{}' in ('Violeta','Turquesa','Ouro','Rosa','Verde','Azul');end if;
 if k in ('annotations','cyberAnnotations') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=42000; end if;
 if k='vehicleSpeed' then return v='""'::jsonb or (jsonb_typeof(v)='number' and v::text ~ '^[0-6]$');end if;
 if k ~ '^_stat[0-4]$' then return jsonb_typeof(v)='number' and v::text ~ '^[2-9]$';end if;
 if k='portrait' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=240000 and (v#>>'{}'='' or v#>>'{}' ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$');end if;
 if k in ('vehicleIcon','_icon') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=24; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleMods','vehicleCapacity','cyberNotes','fashion','_bond','_aid','_flaw','_specialty','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k='limit' then 12 when k in ('breath','adrenaline','evolution','_loss') then 99 when k='hero' then 2147483647
  when k in ('bullets','speed') then 6
  when k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $$;
revoke all on function mesa_private.check_sheet(text,jsonb) from public,anon,authenticated;

-- MNEMOSYNE 2.0
-- Recibos privados. Nenhum novo comando é executado durante a consulta.
create or replace function public.my_roll_receipt(p_request uuid,p_params jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(e) from mesa_private.roll_receipts r join public.roll_events e on e.seq=r.event_seq
 where r.actor=auth.uid() and public.my_access() is not null and r.request=p_request and r.params=p_params
$$;
revoke all on function public.my_roll_receipt(uuid,jsonb) from public,anon;
grant execute on function public.my_roll_receipt(uuid,jsonb) to authenticated;

-- A assinatura de origem fica no banco. Não aceitar eventos editados ou de outra mesa.
create table if not exists mesa_private.game_copies(
 id uuid primary key, fingerprint bytea not null, imported_at timestamptz
);
revoke all on mesa_private.game_copies from public,anon,authenticated;

create or replace function mesa_private.game_data()
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'characters',coalesce((select jsonb_agg(c order by c.id) from public.characters c),'[]'),
 'fields',coalesce((select jsonb_agg(f order by f.character_id,f.field) from public.sheet_fields f),'[]'),
 'drafts',coalesce((select jsonb_agg(d order by d.id) from mesa_private.scene_drafts d),'[]'),
 'active',(select to_jsonb(a) from mesa_private.active_scene a),
 'states',coalesce((select jsonb_agg(s order by s.module_id,s.field) from mesa_private.scene_states s),'[]'),
 'network',coalesce((select jsonb_agg(n order by n.module_id,n.node_id) from mesa_private.network_state n),'[]'),
 'notes',coalesce((select jsonb_agg(n order by n.id) from mesa_private.director_notes n),'[]'),
 'rolls',coalesce((select jsonb_agg(e order by e.seq) from public.roll_events e),'[]'))
$$;
create or replace function public.export_game() returns jsonb language plpgsql security definer set search_path='' as $$
declare data jsonb; ref uuid:=gen_random_uuid();
begin
 if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege;end if;
 data:=mesa_private.game_data();
 insert into mesa_private.game_copies values(ref,sha256(convert_to(data::text,'UTF8')),null);
 -- Send the canonical JSON as text so a JS number round trip cannot change the fingerprint.
 return jsonb_build_object('format','mnemosyne-game','version',2,'id',ref,'date',now(),'data',data::text);
end $$;
create or replace function public.restore_game(p_copy jsonb,p_before uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare data jsonb; ref uuid; stats jsonb; backup mesa_private.game_copies;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for update;
 if not found then raise insufficient_privilege;end if;
 if p_copy->>'format' is distinct from 'mnemosyne-game' or p_copy->>'version' is distinct from '2' or jsonb_typeof(p_copy->'data') is distinct from 'string' then raise invalid_parameter_value;end if;
 ref:=(p_copy->>'id')::uuid;
 select * into backup from mesa_private.game_copies where id=ref for update;
 if not found or backup.fingerprint is distinct from sha256(convert_to(p_copy->>'data','UTF8')) then raise exception 'Arquivo alterado ou de outra campanha.' using errcode='22023';end if;
 if backup.imported_at is not null then raise exception 'Esta cópia já foi restaurada.' using errcode='40001';end if;
 data:=(p_copy->>'data')::jsonb;
 select jsonb_object_agg(key,jsonb_array_length(value)) into stats from jsonb_each(data) where jsonb_typeof(value)='array';
 if p_before is null then return stats; end if;
 lock table public.characters,public.sheet_fields,public.roll_events,mesa_private.scene_drafts,mesa_private.active_scene,mesa_private.scene_states,mesa_private.network_state,public.scene_signal in share row exclusive mode;
 if p_before=ref or not exists(select from mesa_private.game_copies where id=p_before and fingerprint=sha256(convert_to(mesa_private.game_data()::text,'UTF8'))) then
 raise exception 'A mesa mudou. Exporte uma nova cópia preventiva.' using errcode='40001';end if;
 -- Restore by immutable IDs. No account changes, no history truncation or deletion of newer characters.
 insert into public.characters as t select * from jsonb_populate_recordset(null::public.characters,data->'characters')
 on conflict(id) do update set name=excluded.name,version=t.version+1,updated_at=now();
 insert into public.sheet_fields as t select * from jsonb_populate_recordset(null::public.sheet_fields,data->'fields')
 on conflict(character_id,field) do update set value=excluded.value,version=t.version+1;
 insert into mesa_private.scene_drafts as t select * from jsonb_populate_recordset(null::mesa_private.scene_drafts,data->'drafts')
 on conflict(id) do update set name=excluded.name,notes=excluded.notes,modules=excluded.modules,version=t.version+1,saved_at=now();
 insert into mesa_private.director_notes select * from jsonb_populate_recordset(null::mesa_private.director_notes,data->'notes')
 on conflict(id) do update set body=excluded.body;
 insert into public.roll_events overriding system value select * from jsonb_populate_recordset(null::public.roll_events,data->'rolls')
 on conflict(id) do nothing;
 delete from mesa_private.active_scene where singleton;
 delete from mesa_private.scene_states where module_id is not null;
 delete from mesa_private.network_state where module_id is not null;
 if data->'active'<>'null'::jsonb then
 insert into mesa_private.active_scene select * from jsonb_populate_record(null::mesa_private.active_scene,data->'active');
 insert into mesa_private.scene_states select * from jsonb_populate_recordset(null::mesa_private.scene_states,data->'states');
 insert into mesa_private.network_state select * from jsonb_populate_recordset(null::mesa_private.network_state,data->'network');
 end if;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
 update mesa_private.game_copies set imported_at=now() where id=ref;
 return stats;
end $$;
revoke all on function mesa_private.game_data(),public.export_game(),public.restore_game(jsonb,uuid) from public,anon,authenticated;
grant execute on function public.export_game(),public.restore_game(jsonb,uuid) to authenticated;

create or replace function mesa_private.check_sheet(k text,v jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(melee|contact|companion|weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'melee' then 'name effect mods icon'
    when 'contact' then 'name bond aid flaw icon'
    when 'companion' then 'name bond aid flaw icon specialty stat0 stat1 stat2 stat3 stat4 maximum loss'
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit icon'
    when 'advantage' then 'name effect used icon color'
    when 'item' then 'name quantity effect icon stored'
    when 'experience' then 'name effect used type icon'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods icon'
    when 'condition' then 'name active effect icon'
    when 'shield' then 'armored loss maximum'
    else 'name capacity effect mods frequency used upgradeUsed icon' end;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='companion' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,3);end if;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,case when v->>'armored'='true' then 6 else 3 end);end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k ~ '^order(weapon|contact|companion|condition|item|implant|experience|advantage)$' then
  return jsonb_typeof(v)='string' and length(v#>>'{}')<=60000 and (v#>>'{}') ~ '^(([a-z]+:[0-9a-f-]{36})(,[a-z]+:[0-9a-f-]{36})*)?$';
 end if;
 if k in ('breathMax','adrenalineMax','heroMax','evolutionMax','_maximum') then
   return jsonb_typeof(v)='number' and v::text ~ '^[1-9][0-9]?$';
 end if;
 -- Both legacy texts may contain 20,000 characters each.
 if k in ('_stored','vehicleHidden','deckHidden') then return jsonb_typeof(v)='boolean'; end if;
 if k='_color' then return jsonb_typeof(v)='string' and v#>>'{}' in ('Violeta','Turquesa','Ouro','Rosa','Verde','Azul');end if;
 if k in ('annotations','cyberAnnotations') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=42000; end if;
 if k='vehicleSpeed' then return v='""'::jsonb or (jsonb_typeof(v)='number' and v::text ~ '^[0-6]$');end if;
 if k ~ '^_stat[0-4]$' then return jsonb_typeof(v)='number' and v::text ~ '^[2-9]$';end if;
 if k='portrait' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=240000 and (v#>>'{}'='' or v#>>'{}' ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$');end if;
 if k in ('vehicleIcon','_icon') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=24; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleMods','vehicleCapacity','cyberNotes','fashion','_bond','_aid','_flaw','_specialty','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k='limit' then 12 when k in ('breath','adrenaline','evolution','_loss') then 99 when k='hero' then 2147483647
  when k in ('bullets','speed') then 6
  when k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $$;
revoke all on function mesa_private.check_sheet(text,jsonb) from public,anon,authenticated;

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
 update public.session_signal set seq=seq+1 where singleton=true;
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
  update public.session_signal set seq=seq+1 where singleton=true;
 end if;
 insert into mesa_private.roll_receipts values(p_actor,p_request,p_params,e.seq);
 return jsonb_build_object('event',e);
end $$;
revoke all on function public.roll_command(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.roll_command(uuid,uuid,jsonb,jsonb) to service_role;

create or replace function mesa_private.scene_fields(kind text) returns text[] language sql immutable set search_path='' as $$
 select case kind when 'counter' then array['count'] when 'text' then array[]::text[] when 'image' then array[]::text[] when 'objective' then array[]::text[] when 'npc' then array['breath'] when 'companion' then array[]::text[] when 'net' then array['trace'] when 'chase' then array['progress','speed'] when 'enemy' then array['breath','status'] when 'hack' then array['status'] end
$$;
create or replace function mesa_private.scene_limit(m jsonb,k text) returns int language sql immutable set search_path='' as $$
 select case k when 'count' then (m->>'capacity')::int when 'trace' then 6 when 'progress' then (m->>'goal')::int when 'speed' then 6 when 'breath' then (m->>'capacity')::int end
$$;
create or replace function public.save_scene(p_id uuid,p_version int,p_name text,p_notes text,p_modules jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m->>'kind'='counter' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]?$'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false) or jsonb_typeof(m->'down') is distinct from 'boolean') then raise invalid_parameter_value;end if;
  if m->>'kind'='image' and not coalesce(mesa_private.check_sheet('portrait',m->'image') and length(m->>'image')>10,false) then raise invalid_parameter_value;end if;
  if m->>'kind'='npc' then
    if m->'capacity' is distinct from '3'::jsonb or jsonb_typeof(m->'traits') is distinct from 'object'
    or (m->'traits')-array['stat0','stat1','stat2','stat3','stat4'] <> '{}'::jsonb
    or exists(select from generate_series(0,4) i where not coalesce(mesa_private.check_sheet('_stat'||i,m->'traits'->('stat'||i)),false))
    then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='companion' and (m->>'owner' is null or jsonb_typeof(m->'ref') is distinct from 'string'
     or not (m->>'ref' ~ '^companion:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) then raise invalid_parameter_value;end if;
  if m->>'owner' is not null and (m->>'kind' not in ('companion','chase') or (m->>'owner')::uuid::text<>m->>'owner') then raise invalid_parameter_value;end if;

  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m ? 'abilities' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'abilities')<>'array' then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(m->'abilities') a where jsonb_typeof(a->'name') is distinct from 'string'
      or jsonb_typeof(a->'effect') is distinct from 'string' or length(a->>'name')>160 or length(a->>'effect')>20000)
      then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $$;
create or replace function mesa_private.scene_view(p_name text,p_modules jsonb,p_director boolean,p_character uuid,p_keep boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if m->>'kind'='counter' then cfg:=cfg||jsonb_build_object('color',m->>'color','down',m->'down');end if;
  if m->>'kind'='image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $$;
create or replace function public.add_scene_ally(p_revision int,p_module jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare k text; d mesa_private.scene_drafts; live mesa_private.active_scene;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege;end if;
 perform from public.scene_signal where revision=p_revision for update;
 if not found then raise exception 'A cena mudou. Confira a mesa.' using errcode='40001';end if;
 select * into strict live from mesa_private.active_scene where singleton for update;
 select * into strict d from mesa_private.scene_drafts where id=live.source for update;
 if not coalesce(p_module->>'kind' in ('npc','companion','enemy','hack','counter','objective','image','text','net','chase'),false) or exists(
    select from jsonb_array_elements(live.modules) x where x->>'id'=p_module->>'id' or
    (p_module->>'kind'='companion' and x->>'kind'='companion' and x->>'owner'=p_module->>'owner' and x->>'ref'=p_module->>'ref'))
 then raise exception 'Aliado já presente ou inválido.' using errcode='40001';end if;
 if p_module->>'kind'='companion' and not exists(select from public.sheet_fields f join public.characters c on c.id=f.character_id
  where f.character_id=(p_module->>'owner')::uuid and f.field=p_module->>'ref' and f.value is not null and c.archived_at is null)
 then raise exception 'Companheiro indisponível.' using errcode='40001';end if;
 perform public.save_scene(d.id,d.version,d.name,d.notes,d.modules||jsonb_build_array(p_module));
 foreach k in array mesa_private.scene_fields(p_module->>'kind') loop
   insert into mesa_private.scene_states(module_id,field,value) values((p_module->>'id')::uuid,k,p_module->'initial'->k);
 end loop;
 if p_module->>'kind'='net' then
   insert into mesa_private.network_state(module_id,node_id,status)
     select (p_module->>'id')::uuid,(n->>'id')::uuid,coalesce(n->>'status','') from jsonb_array_elements(p_module->'nodes') n;
 end if;
 update mesa_private.active_scene set modules=modules||jsonb_build_array(p_module) where singleton;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;
revoke all on function public.add_scene_ally(int,jsonb) from public,anon,authenticated;
grant execute on function public.add_scene_ally(int,jsonb) to authenticated;

create or replace function public.reveal_module(p_revision int,p_module uuid,p_visible boolean)
returns void language plpgsql security definer set search_path='' as $$
declare live mesa_private.active_scene; pos int;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found or p_visible is null then raise insufficient_privilege;end if;
 perform from public.scene_signal where revision=p_revision for update;
 if not found then raise exception 'Cena alterada. Confira a visibilidade.' using errcode='40001';end if;
 select * into strict live from mesa_private.active_scene where singleton for update;
 select ord-1 into strict pos from jsonb_array_elements(live.modules) with ordinality t(m,ord) where m->>'id'=p_module::text;
 update mesa_private.active_scene set modules=jsonb_set(modules,array[pos::text,'visible'],to_jsonb(p_visible)) where singleton;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;
revoke all on function public.reveal_module(int,uuid,boolean) from public,anon;
grant execute on function public.reveal_module(int,uuid,boolean) to authenticated;

create table if not exists mesa_private.templates(
 id uuid primary key, version integer default 1, name text not null check(length(trim(name)) between 1 and 160),
 folder text default '' check(length(folder)<=100), tags text default '' check(length(tags)<=500),
 favorite boolean default false, archived boolean default false, used timestamptz, item jsonb not null);
revoke all on mesa_private.templates from public,anon,authenticated;
create or replace function public.models(p_action text default 'list',p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare model jsonb:=p_data->'item'; token uuid:=gen_random_uuid();
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege;end if;
 if p_action='add' then
  if jsonb_typeof(model) is distinct from 'object' or length(model::text)>2000000 or model->>'kind'='companion' then raise invalid_parameter_value;end if;
  -- Use the same validation as a draft in this transaction. Never publish it.
  perform public.save_scene(token,0,'Modelo','',jsonb_build_array(model));
  delete from mesa_private.scene_drafts where id=token;
  insert into mesa_private.templates(id,name,item,folder,tags) values((p_data->>'id')::uuid,p_data->>'name',model,coalesce(p_data->>'folder',''),coalesce(p_data->>'tags','')) on conflict do nothing;
 elsif p_action='use' then
  update mesa_private.templates set used=now() where id=(p_data->>'id')::uuid;
 elsif p_action='edit' then
  update mesa_private.templates set version=version+1,name=p_data->>'name',folder=p_data->>'folder',tags=p_data->>'tags',favorite=(p_data->>'favorite')::boolean,archived=(p_data->>'archived')::boolean
   where id=(p_data->>'id')::uuid and version=(p_data->>'version')::int;
  if not found then raise exception 'Modelo alterado em outra janela.' using errcode='40001';end if;
 elsif p_action is distinct from 'list' then raise invalid_parameter_value;end if;
 return coalesce((select jsonb_agg(t order by favorite desc,used desc nulls last,name) from mesa_private.templates t),'[]');
end $$;
revoke all on function public.models(text,jsonb) from public,anon;
grant execute on function public.models(text,jsonb) to authenticated;

create table if not exists mesa_private.invasion(
 id uuid primary key default gen_random_uuid(), scene uuid not null, module uuid not null,
 node uuid, at timestamptz default clock_timestamp(), change text not null);
create index if not exists invasion_recent on mesa_private.invasion(scene,module,at desc);
revoke all on mesa_private.invasion from public,anon,authenticated;
create or replace function mesa_private.log_network() returns trigger language plpgsql set search_path='' as $$
declare msg text; n uuid; src uuid;
begin
 select source into src from mesa_private.active_scene;
 if src is null then return new;end if;
 if tg_table_name='scene_states' then
  if new.field<>'trace' or old.value=new.value then return new;end if;
  msg:='Rastreio '||old.value::text||' → '||new.value::text;
 else
  n:=new.node_id;
  msg:=case when new.hacked is distinct from old.hacked or new.access_mode is distinct from old.access_mode then
    case when new.hacked then 'Hackeado' when new.access_mode='available' then 'Acessível' when new.access_mode='locked' then 'Bloqueado' else 'Acesso automático' end
   when new.status is distinct from old.status then 'Estado alterado'
   when new.marks is distinct from old.marks then
    (select string_agg(case k when 'health' then 'Fôlego' else 'Marcador' end||' '||coalesce(old.marks->>k,'0')||' → '||v,', ')
     from jsonb_each_text(new.marks) f(k,v) where old.marks->>k is distinct from v) end;
 end if;
 if msg is not null then insert into mesa_private.invasion(scene,module,node,change) values(src,new.module_id,n,msg);end if;
 return new;
end $$;
revoke all on function mesa_private.log_network() from public,anon,authenticated;
drop trigger if exists log_node on mesa_private.network_state;
create trigger log_node after update on mesa_private.network_state for each row execute function mesa_private.log_network();
drop trigger if exists log_trace on mesa_private.scene_states;
create trigger log_trace after update on mesa_private.scene_states for each row execute function mesa_private.log_network();
create or replace function public.invasion_feed(p_module uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a jsonb:=public.my_access(); admin boolean:=a->>'role'='director'; m jsonb; src uuid;
begin
 if a is null then raise insufficient_privilege;end if;
 select l.source,x into src,m from mesa_private.active_scene l cross join lateral jsonb_array_elements(l.modules) x
 where x->>'id'=p_module::text and x->>'kind'='net' and (admin or mesa_private.scene_shows(x,'name'));
 if not found then return '[]';end if;
 return coalesce((select jsonb_agg(r order by at desc) from (
 select i.at,i.change,n->>'name' as name from mesa_private.invasion i left join lateral jsonb_array_elements(m->'nodes') n on n->>'id'=i.node::text
 where i.scene=src and i.module=p_module and ((i.node is null and (admin or mesa_private.scene_shows(m,'trace')))
 or (n is not null and (admin or n->'visible'='true'::jsonb))) order by i.at desc limit 60) r),'[]');
end $$;
revoke all on function public.invasion_feed(uuid) from public,anon;
grant execute on function public.invasion_feed(uuid) to authenticated;

create or replace function mesa_private.game_data()
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'episodes',coalesce((select jsonb_agg(e order by id) from mesa_private.episodes e),'[]'),
 'tests',coalesce((select jsonb_agg(e order by id) from mesa_private.tests e),'[]'),
 'entries',coalesce((select jsonb_agg(e order by test_id,character_id) from mesa_private.entries e),'[]'),
 'templates',coalesce((select jsonb_agg(e order by id) from mesa_private.templates e),'[]'),
 'invasion',coalesce((select jsonb_agg(e order by id) from mesa_private.invasion e),'[]'),
 'characters',coalesce((select jsonb_agg(c order by c.id) from public.characters c),'[]'),
 'fields',coalesce((select jsonb_agg(f order by f.character_id,f.field) from public.sheet_fields f),'[]'),
 'drafts',coalesce((select jsonb_agg(d order by d.id) from mesa_private.scene_drafts d),'[]'),
 'active',(select to_jsonb(a) from mesa_private.active_scene a),
 'states',coalesce((select jsonb_agg(s order by s.module_id,s.field) from mesa_private.scene_states s),'[]'),
 'network',coalesce((select jsonb_agg(n order by n.module_id,n.node_id) from mesa_private.network_state n),'[]'),
 'notes',coalesce((select jsonb_agg(n order by n.id) from mesa_private.director_notes n),'[]'),
 'rolls',coalesce((select jsonb_agg(e order by e.seq) from public.roll_events e),'[]'))
$$;
create or replace function public.export_game() returns jsonb language plpgsql security definer set search_path='' as $$
declare data jsonb; ref uuid:=gen_random_uuid();
begin
 if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege;end if;
 data:=mesa_private.game_data();
 insert into mesa_private.game_copies values(ref,sha256(convert_to(data::text,'UTF8')),null);
 -- Send the canonical JSON as text so a JS number round trip cannot change the fingerprint.
 return jsonb_build_object('format','mnemosyne-game','version',2,'id',ref,'date',now(),'data',data::text);
end $$;
create or replace function public.restore_game(p_copy jsonb,p_before uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare data jsonb; ref uuid; stats jsonb; backup mesa_private.game_copies;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for update;
 if not found then raise insufficient_privilege;end if;
 if p_copy->>'format' is distinct from 'mnemosyne-game' or p_copy->>'version' is distinct from '2' or jsonb_typeof(p_copy->'data') is distinct from 'string' then raise invalid_parameter_value;end if;
 ref:=(p_copy->>'id')::uuid;
 select * into backup from mesa_private.game_copies where id=ref for update;
 if not found or backup.fingerprint is distinct from sha256(convert_to(p_copy->>'data','UTF8')) then raise exception 'Arquivo alterado ou de outra campanha.' using errcode='22023';end if;
 if backup.imported_at is not null then raise exception 'Esta cópia já foi restaurada.' using errcode='40001';end if;
 data:=(p_copy->>'data')::jsonb;
 select jsonb_object_agg(key,jsonb_array_length(value)) into stats from jsonb_each(data) where jsonb_typeof(value)='array';
 if p_before is null then return stats; end if;
 lock table public.characters,public.sheet_fields,public.roll_events,mesa_private.scene_drafts,mesa_private.active_scene,mesa_private.scene_states,mesa_private.network_state,public.scene_signal,public.session_signal,mesa_private.episodes,mesa_private.tests,mesa_private.entries,mesa_private.templates,mesa_private.invasion in share row exclusive mode;
 if p_before=ref or not exists(select from mesa_private.game_copies where id=p_before and fingerprint=sha256(convert_to(mesa_private.game_data()::text,'UTF8'))) then
 raise exception 'A mesa mudou. Exporte uma nova cópia preventiva.' using errcode='40001';end if;
 -- Restore by immutable IDs. No account changes, no history truncation or deletion of newer characters.
 insert into public.characters as t select * from jsonb_populate_recordset(null::public.characters,data->'characters')
 on conflict(id) do update set name=excluded.name,version=t.version+1,updated_at=now();
 insert into public.sheet_fields as t select * from jsonb_populate_recordset(null::public.sheet_fields,data->'fields')
 on conflict(character_id,field) do update set value=excluded.value,version=t.version+1;
 insert into mesa_private.scene_drafts as t select * from jsonb_populate_recordset(null::mesa_private.scene_drafts,data->'drafts')
 on conflict(id) do update set name=excluded.name,notes=excluded.notes,modules=excluded.modules,version=t.version+1,saved_at=now();
 insert into mesa_private.director_notes select * from jsonb_populate_recordset(null::mesa_private.director_notes,data->'notes')
 on conflict(id) do update set body=excluded.body;
 insert into public.roll_events overriding system value select * from jsonb_populate_recordset(null::public.roll_events,data->'rolls')
 on conflict(id) do nothing;
 delete from mesa_private.active_scene where singleton;
 delete from mesa_private.scene_states where module_id is not null;
 delete from mesa_private.network_state where module_id is not null;
 if data->'active'<>'null'::jsonb then
 insert into mesa_private.active_scene select * from jsonb_populate_record(null::mesa_private.active_scene,data->'active');
 insert into mesa_private.scene_states select * from jsonb_populate_recordset(null::mesa_private.scene_states,data->'states');
 insert into mesa_private.network_state select * from jsonb_populate_recordset(null::mesa_private.network_state,data->'network');
 end if;
 -- Closed sessions and official results are append-only. Do not reopen past tests.
 insert into mesa_private.episodes select * from jsonb_populate_recordset(null::mesa_private.episodes,data->'episodes') on conflict do nothing;
 insert into mesa_private.tests select * from jsonb_populate_recordset(null::mesa_private.tests,data->'tests') on conflict do nothing;
 insert into mesa_private.entries select * from jsonb_populate_recordset(null::mesa_private.entries,data->'entries') on conflict do nothing;
 insert into mesa_private.invasion select * from jsonb_populate_recordset(null::mesa_private.invasion,data->'invasion') on conflict do nothing;
 insert into mesa_private.templates as t select * from jsonb_populate_recordset(null::mesa_private.templates,data->'templates')
 on conflict(id) do update set version=t.version+1,name=excluded.name,folder=excluded.folder,tags=excluded.tags,favorite=excluded.favorite,archived=excluded.archived,item=excluded.item;
 update public.session_signal set seq=seq+1 where singleton=true;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
 update mesa_private.game_copies set imported_at=now() where id=ref;
 return stats;
end $$;
revoke all on function mesa_private.game_data(),public.export_game(),public.restore_game(jsonb,uuid) from public,anon,authenticated;
grant execute on function public.export_game(),public.restore_game(jsonb,uuid) to authenticated;

-- Presence is ephemeral. Exclude it from backups and expose only recent character
-- IDs to the Director. A suspended browser is not evidence of disconnection.
create table if not exists mesa_private.seen (
  account uuid primary key references auth.users(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  at timestamptz not null
);
revoke all on mesa_private.seen from public,anon,authenticated;

create or replace function public.session_sync(p_archive boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m mesa_private.memberships; recent jsonb:='[]';
begin
 select * into m from mesa_private.memberships where user_id=auth.uid() and active;
 if not found then raise insufficient_privilege;end if;
 if m.role='director' then
   select coalesce(jsonb_agg(s.character_id),'[]') into recent
   from mesa_private.seen s join mesa_private.memberships a on a.user_id=s.account and a.character_id=s.character_id
   where a.active and s.at > now()-interval '90 seconds';
 else
   insert into mesa_private.seen as s values(m.user_id,m.character_id,now())
   on conflict(account) do update set character_id=excluded.character_id,at=excluded.at
   where s.at < now()-interval '20 seconds' or s.character_id<>excluded.character_id;
 end if;
 return public.session_view(p_archive)||jsonb_build_object('recent',recent);
end $$;

-- Compare the Director's baseline under lock before saving or closing.
create or replace function public.episode_notes(p_id uuid,p_before text,p_notes text,p_close boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare e mesa_private.episodes;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege;end if;
 if p_notes is null or length(p_notes)>20000 then raise invalid_parameter_value;end if;
 select * into e from mesa_private.episodes where id=p_id and ended is null for update;
 if not found or (e.notes is distinct from p_before and e.notes is distinct from p_notes) then
   raise exception 'Episódio alterado. Confira as anotações salvas.' using errcode='40001';
 end if;
 update mesa_private.episodes set notes=p_notes,ended=case when p_close then now() end where id=p_id;
 update public.session_signal set seq=seq+1 where singleton=true;
end $$;
revoke all on function public.session_sync(boolean),public.episode_notes(uuid,text,text,boolean) from public,anon;
grant execute on function public.session_sync(boolean),public.episode_notes(uuid,text,text,boolean) to authenticated;

-- A regular save must still reject a deleted row. Only an explicit undo can
-- restore it in place. Preserve the immutable key used by companion links.
create or replace function public.restore_card(p_id uuid,p_field text,p_value jsonb,p_version int)
returns public.sheet_fields language plpgsql security definer set search_path='' as $$
declare restored public.sheet_fields;
begin
 perform from public.characters where id=p_id and archived_at is null for share;
 if not found then raise insufficient_privilege;end if;
 perform from mesa_private.memberships where user_id=auth.uid() and active and (role='director' or character_id=p_id) for share;
 if not found then raise insufficient_privilege;end if;
 if p_field not like '%:%' or jsonb_typeof(p_value) is distinct from 'object'
    or not coalesce(mesa_private.check_sheet(p_field,p_value),false)
 then raise invalid_parameter_value;end if;
 update public.sheet_fields set value=p_value,version=version+1
 where character_id=p_id and field=p_field and version=p_version and value is null returning * into restored;
 if not found then raise exception 'Registro alterado em outra edição.' using errcode='40001';end if;
 return restored;
end $$;
revoke all on function public.restore_card(uuid,text,jsonb,int) from public,anon;
grant execute on function public.restore_card(uuid,text,jsonb,int) to authenticated;

-- Name the alert explicitly without copying node text into the audit record.
create or replace function mesa_private.log_network() returns trigger language plpgsql set search_path='' as $$
declare msg text; n uuid; src uuid;
begin
 select source into src from mesa_private.active_scene;
 if src is null then return new;end if;
 if tg_table_name='scene_states' then
  if new.field<>'trace' or old.value=new.value then return new;end if;
  msg:='Rastreio '||old.value::text||' → '||new.value::text;
 else
  n:=new.node_id;
  msg:=case when new.hacked is distinct from old.hacked or new.access_mode is distinct from old.access_mode then
    case when new.hacked then 'Hackeado' when new.access_mode='available' then 'Acessível' when new.access_mode='locked' then 'Bloqueado' else 'Acesso automático' end
   when new.status is distinct from old.status then 'Estado alterado'
   when new.marks->'alert' is distinct from old.marks->'alert' then
    case when new.marks->>'alert'='1' then 'Alerta do Black ICE ativado'
         when old.marks->>'alert'='1' then 'Alerta do Black ICE desativado' end
   when new.marks is distinct from old.marks then
    (select string_agg(case k when 'health' then 'Fôlego' else 'Marcador' end||' '||coalesce(old.marks->>k,'0')||' → '||v,', ')
     from jsonb_each_text(new.marks) f(k,v) where coalesce(old.marks->>k,'0') is distinct from v) end;
 end if;
 if msg is not null then insert into mesa_private.invasion(scene,module,node,change) values(src,new.module_id,n,msg);end if;
 return new;
end $$;
revoke all on function mesa_private.log_network() from public,anon,authenticated;

-- Take a template only from the published scene, never from a newer private draft.
create or replace function public.module_source(p_revision int, p_module uuid, p_current boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare item jsonb; snapshot jsonb; values_now jsonb;
begin
 if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege;end if;
 select m into item from mesa_private.active_scene a
 join public.scene_signal s on s.singleton and s.revision=p_revision
 cross join lateral jsonb_array_elements(a.modules) m
 where a.singleton and m->>'id'=p_module::text and m->>'kind'<>'companion';
 if not found then raise exception 'Confira a cena atual antes de copiar.' using errcode='40001';end if;
 if p_current then
   -- Includes the manual or linked vehicle speed without retaining its character.
   snapshot:=mesa_private.scene_view('',jsonb_build_array(item),true,null,true);
   select jsonb_object_agg(key,value->'value') into values_now
    from jsonb_each(snapshot#>'{modules,0,states}');
   item:=jsonb_set(item,'{initial}',coalesce(values_now,'{}'));
 end if;
 item:=(item-array['owner','ref','runners','allow'])||jsonb_build_object('allow','{}'::jsonb);
 if item->>'kind'='net' then item:=item||'{"runners":[]}'::jsonb;end if;
 return item;
end $$;
revoke all on function public.module_source(int,uuid,boolean) from public,anon;
grant execute on function public.module_source(int,uuid,boolean) to authenticated;

-- Retain a single prior number under the existing sheet_fields RLS policy.
-- Never retain free text, portraits or the full contents of a card.
alter table public.sheet_fields
  add column if not exists previous_amount integer,
  add column if not exists amount_changed_at timestamptz;

create or replace function mesa_private.track_resource()
returns trigger language plpgsql set search_path='' as $$
declare prior int; current_amount int;
begin
  new.previous_amount := null;
  new.amount_changed_at := null;
  if new.field = 'shield' then
    prior := coalesce((old.value->>'loss')::int,0);
    current_amount := coalesce((new.value->>'loss')::int,0);
  elsif new.field in ('breath','adrenaline','instability','hero','evolution','ego','bullets','speed','vehicleSpeed') then
    if jsonb_typeof(new.value) is distinct from 'number' then return new; end if;
    current_amount := new.value::text::int;
    if jsonb_typeof(old.value)='number' then
      prior := old.value::text::int;
    elsif new.field='vehicleSpeed' then
      select value::text::int into prior from public.sheet_fields
        where character_id=new.character_id and field='speed';
      prior := coalesce(prior,0);
    else
      prior := case when new.field in ('adrenaline','hero','ego','bullets') then 1 else 0 end;
    end if;
  else
    return new;
  end if;
  if prior is distinct from current_amount then
    new.previous_amount := prior;
    new.amount_changed_at := clock_timestamp();
  elsif tg_op='UPDATE' then
    new.previous_amount := old.previous_amount;
    new.amount_changed_at := old.amount_changed_at;
  end if;
  return new;
end $$;
revoke all on function mesa_private.track_resource() from public,anon,authenticated;
drop trigger if exists record_resource_change on public.sheet_fields;
create trigger record_resource_change before insert or update of value
  on public.sheet_fields for each row execute function mesa_private.track_resource();

-- Clone the published configuration and the confirmed live state in one transaction.
-- Keep progress out of drafts. New nodes start at version one, without copied history.
create or replace function public.copy_live_network(
  p_revision int, p_seq bigint, p_module uuid, p_copy uuid, p_name text, p_visible boolean
) returns void language plpgsql security definer set search_path='' as $$
declare
  source_module jsonb; target jsonb; ids jsonb; points jsonb; links jsonb;
  live mesa_private.active_scene; draft mesa_private.scene_drafts;
begin
  perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
  if not found then raise insufficient_privilege; end if;
  if p_copy is null or p_copy=p_module or p_name is null or length(trim(p_name)) not between 1 and 160
    or p_visible is null then raise invalid_parameter_value; end if;
  perform from public.scene_signal where singleton and revision=p_revision and seq=p_seq for update;
  if not found then raise exception 'A cena mudou. Confira a rede antes de copiar.' using errcode='40001'; end if;
  select * into strict live from mesa_private.active_scene where singleton for update;
  select * into strict draft from mesa_private.scene_drafts where id=live.source for update;
  source_module := public.module_source(p_revision,p_module,false);
  if source_module->>'kind' is distinct from 'net' or exists(
    select from jsonb_array_elements(live.modules || draft.modules) m where m->>'id'=p_copy::text
  ) then raise invalid_parameter_value; end if;

  select jsonb_object_agg(n->>'id',gen_random_uuid()) into ids
    from jsonb_array_elements(source_module->'nodes') n;
  select coalesce(jsonb_agg(
    (n-array['marks','version','access','override']) ||
    jsonb_build_object('id',ids->(n->>'id'),'controls',coalesce((
      select jsonb_agg(c||jsonb_build_object('id',gen_random_uuid()) order by i)
      from jsonb_array_elements(n->'controls') with ordinality t(c,i)
    ),'[]'::jsonb)) order by pos),'[]') into points
  from jsonb_array_elements(source_module->'nodes') with ordinality t(n,pos);
  select coalesce(jsonb_agg(e||jsonb_build_object('id',gen_random_uuid(),
    'source',ids->(e->>'source'),'target',ids->(e->>'target')) order by pos),'[]') into links
  from jsonb_array_elements(source_module->'edges') with ordinality t(e,pos);
  target := source_module || jsonb_build_object('id',p_copy,'name',trim(p_name),
    'visible',p_visible,'nodes',points,'edges',links);

  perform public.save_scene(draft.id,draft.version,draft.name,draft.notes,draft.modules||jsonb_build_array(target));
  insert into mesa_private.scene_states(module_id,field,value)
  select p_copy,'trace',coalesce((select value from mesa_private.scene_states
    where module_id=p_module and field='trace'),source_module#>'{initial,trace}');

  insert into mesa_private.network_state(module_id,node_id,hacked,status,access_mode,marks)
  select p_copy,(fresh->>'id')::uuid,coalesce(s.hacked,false),coalesce(s.status,n->>'status',''),
    s.access_mode,
    (case when n->>'type'='ice' then jsonb_strip_nulls(jsonb_build_object(
      'alert',s.marks->'alert','health',s.marks->'health')) else '{}'::jsonb end)
    || coalesce((select jsonb_object_agg(nc->>'id',s.marks->(oc->>'id'))
      from jsonb_array_elements(n->'controls') with ordinality o(oc,i)
      join jsonb_array_elements(fresh->'controls') with ordinality f(nc,i) using(i)
      where s.marks ? (oc->>'id')),'{}'::jsonb)
  from jsonb_array_elements(source_module->'nodes') with ordinality a(n,pos)
  join jsonb_array_elements(points) with ordinality b(fresh,pos) using(pos)
  left join mesa_private.network_state s on s.module_id=p_module and s.node_id=(n->>'id')::uuid;

  update mesa_private.active_scene set modules=modules||jsonb_build_array(target) where singleton;
  update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;
revoke all on function public.copy_live_network(int,bigint,uuid,uuid,text,boolean) from public,anon;
grant execute on function public.copy_live_network(int,bigint,uuid,uuid,text,boolean) to authenticated;

-- Page by the first step, never by the newest reroll. Preserve roll_events RLS.
create index if not exists roll_roots_recent on public.roll_events(seq desc) where version=1;
create index if not exists roll_roots_episode on public.roll_events(episode_id,seq desc) where version=1;
create index if not exists roll_roots_character on public.roll_events(character_id,seq desc) where version=1;

create or replace function public.roll_search(p_filters jsonb, p_before bigint default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  with roots as materialized (
    select r.roll_id, r.seq from public.roll_events r
    where r.version=1 and (p_before is null or r.seq<p_before)
      and (case when nullif(p_filters->>'roll','') is not null then
        r.roll_id=(p_filters->>'roll')::uuid
      else
        case coalesce(p_filters->>'person','')
          when '' then true when 'director' then r.character_id is null
          else r.character_id=(p_filters->>'person')::uuid end
        and case coalesce(p_filters->>'episode','')
          when '' then true when 'none' then r.episode_id is null
          else r.episode_id=(p_filters->>'episode')::uuid end
        and (nullif(p_filters->>'kind','') is null or r.result->>'kind'=p_filters->>'kind')
        and (nullif(p_filters->>'bet','') is null or r.result#>>'{roll,bet}'=p_filters->>'bet')
        and (nullif(p_filters->>'level','') is null or r.result->>'kind'='mnemosyne')
      end)
    order by r.seq desc limit 31
  ), page as (select * from roots order by seq desc limit 30)
  select jsonb_build_object(
    'events',coalesce((select jsonb_agg(e order by e.seq desc)
      from public.roll_events e join page p using(roll_id)),'[]'),
    'next',case when (select count(*) from roots)>30 then (select min(seq) from page) end
  )
$$;
revoke all on function public.roll_search(jsonb,bigint) from public,anon;
grant execute on function public.roll_search(jsonb,bigint) to authenticated;

-- Same visibility as invasion_feed. Time plus UUID makes equal timestamps unambiguous.
create or replace function public.invasion_page(p_module uuid, p_before timestamptz default null, p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare a jsonb:=public.my_access(); admin boolean:=a->>'role'='director'; m jsonb; src uuid;
begin
 if a is null then raise insufficient_privilege;end if;
 select l.source,x into src,m from mesa_private.active_scene l cross join lateral jsonb_array_elements(l.modules) x
 where x->>'id'=p_module::text and x->>'kind'='net' and (admin or mesa_private.scene_shows(x,'name'));
 if not found then return '[]';end if;
 return coalesce((with visible_nodes as materialized (
   select n->>'id' as id,n->>'name' as name from jsonb_array_elements(m->'nodes') n
   where admin or n->'visible'='true'::jsonb
 ) select jsonb_agg(r order by at desc,id desc) from (
    select i.id,i.at,i.change,n.name from mesa_private.invasion i left join visible_nodes n on n.id=i.node::text
    where i.scene=src and i.module=p_module and (p_before is null or (i.at,i.id)<(p_before,p_id))
    and ((i.node is null and (admin or mesa_private.scene_shows(m,'trace'))) or n.id is not null)
    order by i.at desc,i.id desc limit 61) r),'[]');
end $$;
revoke all on function public.invasion_page(uuid,timestamptz,uuid) from public,anon;
grant execute on function public.invasion_page(uuid,timestamptz,uuid) to authenticated;

commit;
-- One installation hosts one campaign. Keep names available after a model moves.
create table if not exists mesa_private.model_terms (
  kind text not null check (kind in ('folder', 'tag')),
  name text not null check (length(name) between 1 and 500),
  primary key (kind, name)
);
create unique index if not exists model_terms_folded on mesa_private.model_terms(kind, lower(name));
revoke all on mesa_private.model_terms from public, anon, authenticated;

create or replace function mesa_private.template_terms(folder text, tags text)
returns table(kind text, name text) language sql immutable set search_path='' as $$
  select 'folder', trim(folder) where trim(folder) <> ''
  union all
  select 'tag', trim(tag) from unnest(string_to_array(tags, ',')) tag where trim(tag) <> ''
$$;
create or replace function mesa_private.remember_template_terms()
returns trigger language plpgsql set search_path='' as $$
begin
  insert into mesa_private.model_terms
    select * from mesa_private.template_terms(new.folder, new.tags)
    order by kind, lower(name), name on conflict do nothing;
  return new;
end $$;
revoke all on function mesa_private.template_terms(text,text), mesa_private.remember_template_terms()
  from public, anon, authenticated;
drop trigger if exists remember_template_terms on mesa_private.templates;
create trigger remember_template_terms after insert or update of folder, tags on mesa_private.templates
  for each row execute function mesa_private.remember_template_terms();

insert into mesa_private.model_terms
  select terms.* from mesa_private.templates t
  cross join lateral mesa_private.template_terms(t.folder, t.tags) terms
  order by terms.kind, lower(terms.name), terms.name on conflict do nothing;

create or replace function public.model_catalog() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege; end if;
  return (select jsonb_build_object(
    'folders', coalesce(jsonb_agg(name order by lower(name)) filter (where kind='folder'), '[]'),
    'tags', coalesce(jsonb_agg(name order by lower(name)) filter (where kind='tag'), '[]')
  ) from mesa_private.model_terms);
end $$;
revoke all on function public.model_catalog() from public, anon;
grant execute on function public.model_catalog() to authenticated;

-- MNEMOSYNE 2.0 POST-031 MIGRATIONS (recovered from applied migration history)
begin;

-- 20261218000116 mnemosyne_032_session_signal_guard
DO $$ DECLARE f record; BEGIN FOR f IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('session_action','roll_command','restore_game','episode_notes') AND p.prosrc LIKE '%update public.session_signal set seq=seq+1;%' LOOP EXECUTE replace(pg_get_functiondef(f.oid),'update public.session_signal set seq=seq+1;','update public.session_signal set seq=seq+1 where singleton=true;'); END LOOP; END $$;

-- 20261218111950 shared_scene_layout
-- Shared, versioned scene presentation. Private layout tree is never exposed raw to players.
alter table mesa_private.active_scene
  add column if not exists layout jsonb,
  add column if not exists layout_version integer not null default 0;

create or replace function mesa_private.scene_layout_ids(p_node jsonb, p_depth integer default 0)
returns text[] language plpgsql immutable set search_path = '' as $func$
declare child jsonb; found_ids text[] := '{}'::text[]; n integer; axis text;
begin
  if p_node is null or p_node = 'null'::jsonb then return found_ids; end if;
  if p_depth > 48 or jsonb_typeof(p_node) <> 'object' then raise exception 'Invalid scene layout tree' using errcode='22023'; end if;
  axis := p_node->>'kind';
  if axis = 'leaf' then
    if jsonb_typeof(p_node->'id') is distinct from 'string'
      or length(p_node->>'id') not between 1 and 100 then
      raise exception 'Invalid scene layout leaf' using errcode='22023';
    end if;
    return array[p_node->>'id'];
  end if;
  if axis not in ('horizontal','vertical') or jsonb_typeof(p_node->'children') is distinct from 'array' then
    raise exception 'Invalid scene layout group' using errcode='22023';
  end if;
  n := jsonb_array_length(p_node->'children');
  if n < 2 or n > 400 or (axis = 'horizontal' and n > 3) then
    raise exception 'Invalid scene layout group size' using errcode='22023';
  end if;
  for child in select value from jsonb_array_elements(p_node->'children') loop
    found_ids := found_ids || mesa_private.scene_layout_ids(child,p_depth+1);
    if cardinality(found_ids) > 500 then raise exception 'Scene layout too large' using errcode='22023'; end if;
  end loop;
  return found_ids;
end
$func$;

create or replace function mesa_private.scene_layout_visible(p_node jsonb, p_allowed text[])
returns jsonb language plpgsql immutable set search_path = '' as $func$
declare node jsonb; children jsonb := '[]'::jsonb; child jsonb;
begin
  if p_node is null or p_node = 'null'::jsonb then return null; end if;
  if p_node->>'kind' = 'leaf' then
    return case when (p_node->>'id') = any(p_allowed) then p_node else null end;
  end if;
  for node in select value from jsonb_array_elements(p_node->'children') loop
    child := mesa_private.scene_layout_visible(node,p_allowed);
    if child is not null then children := children || jsonb_build_array(child); end if;
  end loop;
  if jsonb_array_length(children) = 0 then return null; end if;
  if jsonb_array_length(children) = 1 then return children->0; end if;
  return jsonb_build_object('kind',p_node->>'kind','children',children);
end
$func$;

create or replace function public.set_scene_layout(p_revision integer, p_version integer, p_layout jsonb)
returns integer language plpgsql security definer set search_path = '' as $func$
declare live mesa_private.active_scene; keys text[]; ident text; item record; modules text[]; roots text[];
begin
  perform 1 from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
  if not found then raise insufficient_privilege; end if;
  perform 1 from public.scene_signal where singleton and revision=p_revision for update;
  if not found then raise exception 'A cena mudou. Reabra a organização.' using errcode='40001'; end if;
  select * into live from mesa_private.active_scene where singleton for update;
  if not found or live.source is null or live.layout_version is distinct from p_version then
    raise exception 'Organização alterada em outra janela. Atualize a cena.' using errcode='40001';
  end if;
  if p_layout is not null and p_layout <> 'null'::jsonb then
    if jsonb_typeof(p_layout) <> 'object' or jsonb_typeof(p_layout->'dividers') is distinct from 'object'
      or not (p_layout ? 'tree') or length(p_layout::text) > 250000 then
      raise exception 'Organização inválida.' using errcode='22023';
    end if;
    keys := mesa_private.scene_layout_ids(p_layout->'tree');
    if cardinality(keys) <> (select count(distinct x) from unnest(keys) x) then
      raise exception 'Cartões duplicados na organização.' using errcode='22023';
    end if;
    select coalesce(array_agg(m->>'id'),'{}'::text[]) into modules
      from jsonb_array_elements(live.modules) m;
    for item in select key, value from jsonb_each(p_layout->'dividers') loop
      if item.key !~ '^divider:[0-9a-fA-F-]{36}$'
        or jsonb_typeof(item.value) <> 'string'
        or length(item.value #>> '{}') > 160
        or not (item.key = any(keys)) then
        raise exception 'Divisor inválido.' using errcode='22023';
      end if;
    end loop;
    if (select count(*) from jsonb_object_keys(p_layout->'dividers')) > 100 then
      raise exception 'Divisores demais.' using errcode='22023';
    end if;
    foreach ident in array keys loop
      if ident like 'divider:%' then
        if not (p_layout->'dividers' ? ident) then raise exception 'Divisor não registrado.' using errcode='22023'; end if;
      elsif not ident = any(modules) then
        raise exception 'Cartão inexistente no layout.' using errcode='22023';
      end if;
    end loop;
    -- Dividers are root-level horizontal boundaries, never embedded in columns.
    select coalesce(array_agg(n->>'id'),'{}'::text[]) into roots from
      jsonb_array_elements(case when p_layout->'tree'->>'kind'='vertical'
        then p_layout->'tree'->'children'
        else jsonb_build_array(p_layout->'tree') end) n
      where n->>'kind'='leaf';
    for item in select key from jsonb_object_keys(p_layout->'dividers') key loop
      if not (item.key = any(roots)) then
        raise exception 'Divisor deve ocupar uma linha inteira.' using errcode='22023';
      end if;
    end loop;
    p_layout := jsonb_build_object('tree',p_layout->'tree','dividers',p_layout->'dividers');
  else
    p_layout := null;
  end if;
  update mesa_private.active_scene set layout=p_layout, layout_version=layout_version+1 where singleton
    returning layout_version into p_version;
  update public.scene_signal set seq=seq+1 where singleton;
  return p_version;
end
$func$;

revoke all on function mesa_private.scene_layout_ids(jsonb,integer),mesa_private.scene_layout_visible(jsonb,text[]) from public,anon,authenticated;
revoke all on function public.set_scene_layout(integer,integer,jsonb) from public,anon,authenticated;
grant execute on function public.set_scene_layout(integer,integer,jsonb) to authenticated;

create or replace function mesa_private.reset_layout_on_scene_change()
returns trigger language plpgsql set search_path = '' as $func$
begin
  if old.source is distinct from new.source then
    new.layout := null;
    new.layout_version := 0;
  end if;
  return new;
end
$func$;
drop trigger if exists scene_layout_reset_source on mesa_private.active_scene;
create trigger scene_layout_reset_source before update on mesa_private.active_scene
for each row execute function mesa_private.reset_layout_on_scene_change();

create or replace function public.scene_snapshot(p_preview uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $func$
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
          'dividers',live.layout->'dividers'));
    end if;
  end if;
  return result;
end
$func$;
revoke all on function public.scene_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.scene_snapshot(uuid) to authenticated;

-- 20261218113625 scene_layout_per_scene
-- Persist an independently versioned layout per draft scene, without exposing private cards.
-- Seed from the active layout before changing the switching trigger.
create table if not exists mesa_private.scene_layouts (
  scene_id uuid primary key references mesa_private.scene_drafts(id) on delete cascade,
  layout jsonb,
  version integer not null default 0 check (version >= 0)
);
alter table mesa_private.scene_layouts enable row level security;
revoke all on mesa_private.scene_layouts from public, anon, authenticated;

insert into mesa_private.scene_layouts(scene_id, layout, version)
select source, layout, layout_version
from mesa_private.active_scene
where source is not null and (layout is not null or layout_version > 0)
on conflict(scene_id) do nothing;

-- Keep active_scene as the fast live snapshot, restore each source's saved
-- layout when the director switches scenes (also covers the first INSERT).
create or replace function mesa_private.reset_layout_on_scene_change()
returns trigger language plpgsql set search_path = '' as $func$
begin
  if tg_op = 'INSERT' or old.source is distinct from new.source then
    select stored.layout, stored.version
    into new.layout, new.layout_version
    from mesa_private.scene_layouts stored
    where stored.scene_id = new.source;
    if not found then
      new.layout := null;
      new.layout_version := 0;
    end if;
  end if;
  return new;
end
$func$;
drop trigger if exists scene_layout_reset_source on mesa_private.active_scene;
create trigger scene_layout_reset_source
before insert or update on mesa_private.active_scene
for each row execute function mesa_private.reset_layout_on_scene_change();

-- Preserve all existing validation and permissions; write both snapshots
-- under the same transaction and the same revision/version lock.
create or replace function public.set_scene_layout(
  p_revision integer, p_version integer, p_layout jsonb
)
returns integer language plpgsql security definer set search_path = '' as $func$
declare
  live mesa_private.active_scene;
  keys text[];
  ident text;
  item record;
  modules text[];
  roots text[];
  saved_version integer;
begin
  perform 1 from mesa_private.memberships
    where user_id = auth.uid() and active and role = 'director' for share;
  if not found then raise insufficient_privilege; end if;
  perform 1 from public.scene_signal
    where singleton and revision = p_revision for update;
  if not found then
    raise exception 'A cena mudou. Reabra a organização.' using errcode = '40001';
  end if;
  select * into live from mesa_private.active_scene where singleton for update;
  if not found or live.source is null or live.layout_version is distinct from p_version then
    raise exception 'Organização alterada em outra janela. Atualize a cena.' using errcode = '40001';
  end if;

  if p_layout is not null and p_layout <> 'null'::jsonb then
    if jsonb_typeof(p_layout) <> 'object'
       or jsonb_typeof(p_layout->'dividers') is distinct from 'object'
       or not (p_layout ? 'tree')
       or length(p_layout::text) > 250000 then
      raise exception 'Organização inválida.' using errcode = '22023';
    end if;
    keys := mesa_private.scene_layout_ids(p_layout->'tree');
    if cardinality(keys) <> (select count(distinct x) from unnest(keys) x) then
      raise exception 'Cartões duplicados na organização.' using errcode = '22023';
    end if;
    select coalesce(array_agg(m->>'id'),'{}'::text[]) into modules
      from jsonb_array_elements(live.modules) m;
    for item in select key, value from jsonb_each(p_layout->'dividers') loop
      if item.key !~ '^divider:[0-9a-fA-F-]{36}$'
         or jsonb_typeof(item.value) <> 'string'
         or length(item.value #>> '{}') > 160
         or not (item.key = any(keys)) then
        raise exception 'Divisor inválido.' using errcode = '22023';
      end if;
    end loop;
    if (select count(*) from jsonb_object_keys(p_layout->'dividers')) > 100 then
      raise exception 'Divisores demais.' using errcode = '22023';
    end if;
    foreach ident in array keys loop
      if ident like 'divider:%' then
        if not (p_layout->'dividers' ? ident) then
          raise exception 'Divisor não registrado.' using errcode = '22023';
        end if;
      elsif not ident = any(modules) then
        raise exception 'Cartão inexistente no layout.' using errcode = '22023';
      end if;
    end loop;
    select coalesce(array_agg(n->>'id'),'{}'::text[]) into roots
      from jsonb_array_elements(
        case when p_layout->'tree'->>'kind'='vertical'
          then p_layout->'tree'->'children'
          else jsonb_build_array(p_layout->'tree') end
      ) n
      where n->>'kind'='leaf';
    for item in select key from jsonb_object_keys(p_layout->'dividers') key loop
      if not (item.key = any(roots)) then
        raise exception 'Divisor deve ocupar uma linha inteira.' using errcode = '22023';
      end if;
    end loop;
    p_layout := jsonb_build_object('tree',p_layout->'tree','dividers',p_layout->'dividers');
  else
    p_layout := null;
  end if;

  update mesa_private.active_scene
    set layout = p_layout, layout_version = layout_version + 1
    where singleton
    returning layout_version into saved_version;

  insert into mesa_private.scene_layouts(scene_id,layout,version)
    values(live.source,p_layout,saved_version)
    on conflict(scene_id) do update
      set layout = excluded.layout, version = excluded.version;

  update public.scene_signal set seq = seq + 1 where singleton;
  return saved_version;
end
$func$;

revoke all on function public.set_scene_layout(integer,integer,jsonb)
  from public,anon,authenticated;
grant execute on function public.set_scene_layout(integer,integer,jsonb)
  to authenticated;

-- 20261218133838 sheet_palette_colors
CREATE OR REPLACE FUNCTION mesa_private.check_sheet(k text, v jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(melee|contact|companion|weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'melee' then 'name effect mods icon'
    when 'contact' then 'name bond aid flaw icon'
    when 'companion' then 'name bond aid flaw icon specialty stat0 stat1 stat2 stat3 stat4 maximum loss'
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit icon'
    when 'advantage' then 'name effect used icon color'
    when 'item' then 'name quantity effect icon stored'
    when 'experience' then 'name effect used type icon'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods icon'
    when 'condition' then 'name active effect icon'
    when 'shield' then 'armored loss maximum'
    else 'name capacity effect mods frequency used upgradeUsed icon' end;
   if kind <> 'shield' then allowed := allowed || ' color'; end if;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='companion' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,3);end if;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,case when v->>'armored'='true' then 6 else 3 end);end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k ~ '^order(weapon|contact|companion|condition|item|implant|experience|advantage)$' then
  return jsonb_typeof(v)='string' and length(v#>>'{}')<=60000 and (v#>>'{}') ~ '^(([a-z]+:[0-9a-f-]{36})(,[a-z]+:[0-9a-f-]{36})*)?$';
 end if;
 if k in ('breathMax','adrenalineMax','heroMax','evolutionMax','_maximum') then
   return jsonb_typeof(v)='number' and v::text ~ '^[1-9][0-9]?$';
 end if;
 -- Both legacy texts may contain 20,000 characters each.
 if k in ('_stored','vehicleHidden','deckHidden') then return jsonb_typeof(v)='boolean'; end if;
 if k in ('_color','vehicleColor') then return jsonb_typeof(v)='string' and (v#>>'{}' in ('','Violeta','Turquesa','Ouro','Rosa','Verde','Azul') or v#>>'{}' ~ '^#[0-9a-fA-F]{6}$');end if;
 if k in ('annotations','cyberAnnotations') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=42000; end if;
 if k='vehicleSpeed' then return v='""'::jsonb or (jsonb_typeof(v)='number' and v::text ~ '^[0-6]$');end if;
 if k ~ '^_stat[0-4]$' then return jsonb_typeof(v)='number' and v::text ~ '^[2-9]$';end if;
 if k='portrait' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=240000 and (v#>>'{}'='' or v#>>'{}' ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$');end if;
 if k in ('vehicleIcon','_icon') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=24; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleMods','vehicleCapacity','cyberNotes','fashion','_bond','_aid','_flaw','_specialty','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k='limit' then 12 when k in ('breath','adrenaline','evolution','_loss') then 99 when k='hero' then 2147483647
  when k in ('bullets','speed') then 6
  when k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $function$;
revoke all on function mesa_private.check_sheet(text,jsonb) from public,anon,authenticated;

-- 20261218134941 character_identity_color
CREATE OR REPLACE FUNCTION mesa_private.check_sheet(k text, v jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(melee|contact|companion|weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'melee' then 'name effect mods icon'
    when 'contact' then 'name bond aid flaw icon'
    when 'companion' then 'name bond aid flaw icon specialty stat0 stat1 stat2 stat3 stat4 maximum loss'
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit icon'
    when 'advantage' then 'name effect used icon color'
    when 'item' then 'name quantity effect icon stored'
    when 'experience' then 'name effect used type icon'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods icon'
    when 'condition' then 'name active effect icon'
    when 'shield' then 'armored loss maximum'
    else 'name capacity effect mods frequency used upgradeUsed icon' end;
   if kind <> 'shield' then allowed := allowed || ' color'; end if;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='companion' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,3);end if;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,case when v->>'armored'='true' then 6 else 3 end);end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k ~ '^order(weapon|contact|companion|condition|item|implant|experience|advantage)$' then
  return jsonb_typeof(v)='string' and length(v#>>'{}')<=60000 and (v#>>'{}') ~ '^(([a-z]+:[0-9a-f-]{36})(,[a-z]+:[0-9a-f-]{36})*)?$';
 end if;
 if k in ('breathMax','adrenalineMax','heroMax','evolutionMax','_maximum') then
   return jsonb_typeof(v)='number' and v::text ~ '^[1-9][0-9]?$';
 end if;
 -- Both legacy texts may contain 20,000 characters each.
 if k in ('_stored','vehicleHidden','deckHidden') then return jsonb_typeof(v)='boolean'; end if;
 if k='identityColor' then return jsonb_typeof(v)='string' and (v#>>'{}'='' or v#>>'{}' ~ '^#[0-9a-fA-F]{6}$');end if;
 if k in ('_color','vehicleColor') then return jsonb_typeof(v)='string' and (v#>>'{}' in ('','Violeta','Turquesa','Ouro','Rosa','Verde','Azul') or v#>>'{}' ~ '^#[0-9a-fA-F]{6}$');end if;
 if k in ('annotations','cyberAnnotations') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=42000; end if;
 if k='vehicleSpeed' then return v='""'::jsonb or (jsonb_typeof(v)='number' and v::text ~ '^[0-6]$');end if;
 if k ~ '^_stat[0-4]$' then return jsonb_typeof(v)='number' and v::text ~ '^[2-9]$';end if;
 if k='portrait' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=240000 and (v#>>'{}'='' or v#>>'{}' ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$');end if;
 if k in ('vehicleIcon','_icon') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=24; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleMods','vehicleCapacity','cyberNotes','fashion','_bond','_aid','_flaw','_specialty','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k='limit' then 12 when k in ('breath','adrenaline','evolution','_loss') then 99 when k='hero' then 2147483647
  when k in ('bullets','speed') then 6
  when k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $function$;
revoke all on function mesa_private.check_sheet(text,jsonb) from public,anon,authenticated;

-- 20261218141558 scene_module_colors
-- Optional module appearance, shared with players only on already-visible modules.
CREATE OR REPLACE FUNCTION public.save_scene(p_id uuid, p_version integer, p_name text, p_notes text, p_modules jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m ? 'color' and (jsonb_typeof(m->'color') is distinct from 'string'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false)) then raise invalid_parameter_value;end if;
  if m->>'kind'='counter' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]?$'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false) or jsonb_typeof(m->'down') is distinct from 'boolean') then raise invalid_parameter_value;end if;
  if m->>'kind'='image' and not coalesce(mesa_private.check_sheet('portrait',m->'image') and length(m->>'image')>10,false) then raise invalid_parameter_value;end if;
  if m->>'kind'='npc' then
    if m->'capacity' is distinct from '3'::jsonb or jsonb_typeof(m->'traits') is distinct from 'object'
    or (m->'traits')-array['stat0','stat1','stat2','stat3','stat4'] <> '{}'::jsonb
    or exists(select from generate_series(0,4) i where not coalesce(mesa_private.check_sheet('_stat'||i,m->'traits'->('stat'||i)),false))
    then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='companion' and (m->>'owner' is null or jsonb_typeof(m->'ref') is distinct from 'string'
     or not (m->>'ref' ~ '^companion:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) then raise invalid_parameter_value;end if;
  if m->>'owner' is not null and (m->>'kind' not in ('companion','chase') or (m->>'owner')::uuid::text<>m->>'owner') then raise invalid_parameter_value;end if;

  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m ? 'abilities' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'abilities')<>'array' then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(m->'abilities') a where jsonb_typeof(a->'name') is distinct from 'string'
      or jsonb_typeof(a->'effect') is distinct from 'string' or length(a->>'name')>160 or length(a->>'effect')>20000)
      then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $function$;

CREATE OR REPLACE FUNCTION mesa_private.scene_view(p_name text, p_modules jsonb, p_director boolean, p_character uuid, p_keep boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if jsonb_typeof(m->'color')='string' and m->>'color' ~ '^#[a-fA-F0-9]{6}$' then
    cfg:=cfg||jsonb_build_object('color',m->>'color');
  end if;
  if m->>'kind'='counter' then cfg:=cfg||jsonb_build_object('down',m->'down');end if;
  if m->>'kind'='image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $function$;

-- Change appearance without republishing, reinitializing states, or replacing draft content.
create or replace function public.set_scene_module_color(p_revision int,p_module uuid,p_color text)
returns void language plpgsql security definer set search_path='' as $$
declare live mesa_private.active_scene; draft mesa_private.scene_drafts; pos int; draft_pos int; item jsonb; next_item jsonb; chosen text;
begin
  perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
  if not found then raise insufficient_privilege; end if;
  if p_module is null or (p_color is not null and p_color !~ '^#[a-fA-F0-9]{6}$') then raise invalid_parameter_value; end if;
  perform from public.scene_signal where singleton and revision=p_revision for update;
  if not found then raise exception 'A cena mudou. Confira a mesa.' using errcode='40001'; end if;
  select * into strict live from mesa_private.active_scene where singleton for update;
  select ord-1,m into strict pos,item from jsonb_array_elements(live.modules) with ordinality t(m,ord) where m->>'id'=p_module::text;
  chosen:=coalesce(lower(p_color),case when item->>'kind'='counter' then '#55dbc9' end);
  next_item:=case when chosen is null then item-'color' else jsonb_set(item,'{color}',to_jsonb(chosen)) end;
  select * into strict draft from mesa_private.scene_drafts where id=live.source for update;
  select ord-1 into draft_pos from jsonb_array_elements(draft.modules) with ordinality t(m,ord)
    where m->>'id'=p_module::text and m->>'kind'=item->>'kind';
  if draft_pos is not null then
    -- Merge just the color; preserve other unpublished edits and never resurrect a deleted module.
    update mesa_private.scene_drafts set
      modules=case when chosen is null then modules #- array[draft_pos::text,'color']
        else jsonb_set(modules,array[draft_pos::text,'color'],to_jsonb(chosen)) end,
      version=version+1,saved_at=clock_timestamp()
      where id=draft.id;
  end if;
  update mesa_private.active_scene set modules=jsonb_set(modules,array[pos::text],next_item) where singleton;
  update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;
revoke all on function public.set_scene_module_color(int,uuid,text) from public,anon,authenticated;
grant execute on function public.set_scene_module_color(int,uuid,text) to authenticated;

-- 20261218142137 scene_ability_palette
CREATE OR REPLACE FUNCTION public.save_scene(p_id uuid, p_version integer, p_name text, p_notes text, p_modules jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m ? 'color' and (jsonb_typeof(m->'color') is distinct from 'string'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false)) then raise invalid_parameter_value;end if;
  if m->>'kind'='counter' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]?$'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false) or jsonb_typeof(m->'down') is distinct from 'boolean') then raise invalid_parameter_value;end if;
  if m->>'kind'='image' and not coalesce(mesa_private.check_sheet('portrait',m->'image') and length(m->>'image')>10,false) then raise invalid_parameter_value;end if;
  if m->>'kind'='npc' then
    if m->'capacity' is distinct from '3'::jsonb or jsonb_typeof(m->'traits') is distinct from 'object'
    or (m->'traits')-array['stat0','stat1','stat2','stat3','stat4'] <> '{}'::jsonb
    or exists(select from generate_series(0,4) i where not coalesce(mesa_private.check_sheet('_stat'||i,m->'traits'->('stat'||i)),false))
    then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='companion' and (m->>'owner' is null or jsonb_typeof(m->'ref') is distinct from 'string'
     or not (m->>'ref' ~ '^companion:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) then raise invalid_parameter_value;end if;
  if m->>'owner' is not null and (m->>'kind' not in ('companion','chase') or (m->>'owner')::uuid::text<>m->>'owner') then raise invalid_parameter_value;end if;

  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m ? 'abilities' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'abilities')<>'array' then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(m->'abilities') a where jsonb_typeof(a->'name') is distinct from 'string'
      or jsonb_typeof(a->'effect') is distinct from 'string' or (a ? 'color' and (jsonb_typeof(a->'color') is distinct from 'string' or not coalesce(a->>'color' ~ '^#[a-fA-F0-9]{6}$',false))) or length(a->>'name')>160 or length(a->>'effect')>20000)
      then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $function$;

CREATE OR REPLACE FUNCTION mesa_private.scene_view(p_name text, p_modules jsonb, p_director boolean, p_character uuid, p_keep boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if jsonb_typeof(m->'color')='string' and m->>'color' ~ '^#[a-fA-F0-9]{6}$' then
    cfg:=cfg||jsonb_build_object('color',m->>'color');
  end if;
  if m->>'kind'='counter' then cfg:=cfg||jsonb_build_object('down',m->'down');end if;
  if m->>'kind'='image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $function$;

-- 20261218144219 scene_divider_palette
CREATE OR REPLACE FUNCTION public.set_scene_layout(p_revision integer, p_version integer, p_layout jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  live mesa_private.active_scene;
  keys text[];
  ident text;
  item record;
  modules text[];
  roots text[];
  saved_version integer;
  colors jsonb;
begin
  perform 1 from mesa_private.memberships
    where user_id = auth.uid() and active and role = 'director' for share;
  if not found then raise insufficient_privilege; end if;
  perform 1 from public.scene_signal
    where singleton and revision = p_revision for update;
  if not found then
    raise exception 'A cena mudou. Reabra a organização.' using errcode = '40001';
  end if;
  select * into live from mesa_private.active_scene where singleton for update;
  if not found or live.source is null or live.layout_version is distinct from p_version then
    raise exception 'Organização alterada em outra janela. Atualize a cena.' using errcode = '40001';
  end if;

  if p_layout is not null and p_layout <> 'null'::jsonb then
    if jsonb_typeof(p_layout) <> 'object'
       or jsonb_typeof(p_layout->'dividers') is distinct from 'object'
       or not (p_layout ? 'tree')
       or length(p_layout::text) > 250000 then
      raise exception 'Organização inválida.' using errcode = '22023';
    end if;
    keys := mesa_private.scene_layout_ids(p_layout->'tree');
    if cardinality(keys) <> (select count(distinct x) from unnest(keys) x) then
      raise exception 'Cartões duplicados na organização.' using errcode = '22023';
    end if;
    select coalesce(array_agg(m->>'id'),'{}'::text[]) into modules
      from jsonb_array_elements(live.modules) m;
    for item in select key, value from jsonb_each(p_layout->'dividers') loop
      if item.key !~ '^divider:[0-9a-fA-F-]{36}$'
         or jsonb_typeof(item.value) <> 'string'
         or length(item.value #>> '{}') > 160
         or not (item.key = any(keys)) then
        raise exception 'Divisor inválido.' using errcode = '22023';
      end if;
    end loop;
    colors := coalesce(p_layout->'dividerColors','{}'::jsonb);
    if jsonb_typeof(colors) <> 'object' then
      raise exception 'Cores de divisores inválidas.' using errcode = '22023';
    end if;
    for item in select key, value from jsonb_each(colors) loop
      if not (p_layout->'dividers' ? item.key)
        or jsonb_typeof(item.value) <> 'string'
        or (item.value #>> '{}') !~ '^#[0-9a-fA-F]{6}$' then
        raise exception 'Cor de divisor inválida.' using errcode = '22023';
      end if;
    end loop;
    if (select count(*) from jsonb_object_keys(p_layout->'dividers')) > 100 then
      raise exception 'Divisores demais.' using errcode = '22023';
    end if;
    foreach ident in array keys loop
      if ident like 'divider:%' then
        if not (p_layout->'dividers' ? ident) then
          raise exception 'Divisor não registrado.' using errcode = '22023';
        end if;
      elsif not ident = any(modules) then
        raise exception 'Cartão inexistente no layout.' using errcode = '22023';
      end if;
    end loop;
    select coalesce(array_agg(n->>'id'),'{}'::text[]) into roots
      from jsonb_array_elements(
        case when p_layout->'tree'->>'kind'='vertical'
          then p_layout->'tree'->'children'
          else jsonb_build_array(p_layout->'tree') end
      ) n
      where n->>'kind'='leaf';
    for item in select key from jsonb_object_keys(p_layout->'dividers') key loop
      if not (item.key = any(roots)) then
        raise exception 'Divisor deve ocupar uma linha inteira.' using errcode = '22023';
      end if;
    end loop;
    p_layout := jsonb_build_object('tree',p_layout->'tree','dividers',p_layout->'dividers','dividerColors',colors);
  else
    p_layout := null;
  end if;

  update mesa_private.active_scene
    set layout = p_layout, layout_version = layout_version + 1
    where singleton
    returning layout_version into saved_version;

  insert into mesa_private.scene_layouts(scene_id,layout,version)
    values(live.source,p_layout,saved_version)
    on conflict(scene_id) do update
      set layout = excluded.layout, version = excluded.version;

  update public.scene_signal set seq = seq + 1 where singleton;
  return saved_version;
end
$function$;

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
$function$;

-- 20261218151110 model_folder_styles
alter table mesa_private.model_terms add column if not exists icon text, add column if not exists color text;
create or replace function public.model_catalog() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege; end if;
return (select jsonb_build_object('folders',coalesce(jsonb_agg(name order by lower(name)) filter(where kind='folder'),'[]'),'tags',coalesce(jsonb_agg(name order by lower(name)) filter(where kind='tag'),'[]'),'folderStyles',coalesce(jsonb_object_agg(lower(name),jsonb_strip_nulls(jsonb_build_object('icon',icon,'color',color))) filter(where kind='folder'),'{}')) from mesa_private.model_terms);
end $$;
create or replace function public.set_model_folder_style(p_name text,p_field text,p_value text) returns jsonb language plpgsql security definer set search_path='' as $$
begin
if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege; end if;
if p_field is null or p_field not in ('icon','color') or (p_value is not null and ((p_field='icon' and p_value !~ '^gi[0-9]{1,5}$') or (p_field='color' and p_value !~ '^#[0-9a-fA-F]{6}$'))) then raise invalid_parameter_value; end if;
update mesa_private.model_terms set icon=case when p_field='icon' then p_value else icon end,color=case when p_field='color' then p_value else color end where kind='folder' and lower(name)=lower(trim(p_name));
if not found then raise invalid_parameter_value; end if;
return public.model_catalog();
end $$;
revoke all on function public.set_model_folder_style(text,text,text) from public,anon;
grant execute on function public.set_model_folder_style(text,text,text) to authenticated;

-- 20261218151853 model_identity_edit
CREATE OR REPLACE FUNCTION public.models(p_action text DEFAULT 'list'::text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare model jsonb:=p_data->'item'; token uuid:=gen_random_uuid();
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege;end if;
 if p_action='add' then
  if jsonb_typeof(model) is distinct from 'object' or length(model::text)>2000000 or model->>'kind'='companion' then raise invalid_parameter_value;end if;
  -- Use the same validation as a draft in this transaction. Never publish it.
  perform public.save_scene(token,0,'Modelo','',jsonb_build_array(model));
  delete from mesa_private.scene_drafts where id=token;
  insert into mesa_private.templates(id,name,item,folder,tags) values((p_data->>'id')::uuid,p_data->>'name',model,coalesce(p_data->>'folder',''),coalesce(p_data->>'tags','')) on conflict do nothing;
 elsif p_action='use' then
  update mesa_private.templates set used=now() where id=(p_data->>'id')::uuid;
 elsif p_action='edit' then
  if p_data ? 'identity' then
   if jsonb_typeof(p_data->'identity') is distinct from 'object' or coalesce(p_data->'identity'->>'icon','') !~ '^(gi[0-9]{1,5})?$' or coalesce(p_data->'identity'->>'color','') !~ '^(#[0-9a-fA-F]{6})?$' then raise invalid_parameter_value; end if;
  end if;
  update mesa_private.templates set item=case when p_data ? 'identity' then (item - 'icon' - 'color') || jsonb_strip_nulls(jsonb_build_object('icon',nullif(p_data->'identity'->>'icon',''),'color',nullif(p_data->'identity'->>'color',''))) else item end,version=version+1,name=p_data->>'name',folder=p_data->>'folder',tags=p_data->>'tags',favorite=(p_data->>'favorite')::boolean,archived=(p_data->>'archived')::boolean
   where id=(p_data->>'id')::uuid and version=(p_data->>'version')::int;
  if not found then raise exception 'Modelo alterado em outra janela.' using errcode='40001';end if;
 elsif p_action is distinct from 'list' then raise invalid_parameter_value;end if;
 return coalesce((select jsonb_agg(t order by favorite desc,used desc nulls last,name) from mesa_private.templates t),'[]');
end $function$;

-- 20261218170540 retire_legacy_vehicle_fields
-- The stable character/vehicle representation now uses vehicleType and vehicleDescription.
-- Transform legacy description values in place, keeping version and timestamps.
UPDATE public.sheet_fields
SET field = 'vehicleDescription'
WHERE field = 'vehicleMods'
  AND NOT EXISTS (
    SELECT 1 FROM public.sheet_fields newer
    WHERE newer.character_id = sheet_fields.character_id AND newer.field = 'vehicleDescription'
  );

-- The two obsolete mechanical properties no longer exist in the game.
-- Any remaining duplicate legacy description is superseded by the new key.
DELETE FROM public.sheet_fields
WHERE field IN ('vehicleMods','vehicleCapacity','vehicleIcon');

CREATE OR REPLACE FUNCTION mesa_private.check_sheet(k text, v jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(melee|contact|companion|weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'melee' then 'name effect mods icon'
    when 'contact' then 'name bond aid flaw icon'
    when 'companion' then 'name bond aid flaw icon specialty stat0 stat1 stat2 stat3 stat4 maximum loss'
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit icon'
    when 'advantage' then 'name effect used icon color'
    when 'item' then 'name quantity effect icon stored'
    when 'experience' then 'name effect used type icon'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods icon'
    when 'condition' then 'name active effect icon'
    when 'shield' then 'armored loss maximum'
    else 'name capacity effect mods frequency used upgradeUsed icon' end;
   if kind <> 'shield' then allowed := allowed || ' color'; end if;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='companion' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,3);end if;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,case when v->>'armored'='true' then 6 else 3 end);end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k ~ '^order(weapon|contact|companion|condition|item|implant|experience|advantage)$' then
  return jsonb_typeof(v)='string' and length(v#>>'{}')<=60000 and (v#>>'{}') ~ '^(([a-z]+:[0-9a-f-]{36})(,[a-z]+:[0-9a-f-]{36})*)?$';
 end if;
 if k in ('breathMax','adrenalineMax','heroMax','evolutionMax','_maximum') then
   return jsonb_typeof(v)='number' and v::text ~ '^[1-9][0-9]?$';
 end if;
 -- Both legacy texts may contain 20,000 characters each.
 if k in ('_stored','vehicleHidden','deckHidden') then return jsonb_typeof(v)='boolean'; end if;
 if k='identityColor' then return jsonb_typeof(v)='string' and (v#>>'{}'='' or v#>>'{}' ~ '^#[0-9a-fA-F]{6}$');end if;
 if k in ('_color','vehicleColor') then return jsonb_typeof(v)='string' and (v#>>'{}' in ('','Violeta','Turquesa','Ouro','Rosa','Verde','Azul') or v#>>'{}' ~ '^#[0-9a-fA-F]{6}$');end if;
 if k in ('annotations','cyberAnnotations') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=42000; end if;
 if k='vehicleSpeed' then return v='""'::jsonb or (jsonb_typeof(v)='number' and v::text ~ '^[0-6]$');end if;
 if k ~ '^_stat[0-4]$' then return jsonb_typeof(v)='number' and v::text ~ '^[2-9]$';end if;
 if k='portrait' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=240000 and (v#>>'{}'='' or v#>>'{}' ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$');end if;
 if k = '_icon' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=24; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleDescription','cyberNotes','fashion','_bond','_aid','_flaw','_specialty','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k='limit' then 12 when k in ('breath','adrenaline','evolution','_loss') then 99 when k='hero' then 2147483647
  when k in ('bullets','speed') then 6
  when k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $function$;

CREATE OR REPLACE FUNCTION mesa_private.has_vehicle(p_owner uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select exists(select from public.characters c join public.sheet_fields f on f.character_id=c.id
  where c.id=p_owner and c.archived_at is null and f.field in ('vehicle','vehicleType','vehicleDescription','speed','shield')
    and f.value not in ('""'::jsonb,'{}'::jsonb,'0'::jsonb))
  and not exists(select from public.sheet_fields where character_id=p_owner and field='vehicleHidden' and value='true'::jsonb)
$function$;

DO $cleanup$
BEGIN
  IF EXISTS (SELECT 1 FROM public.sheet_fields WHERE field IN ('vehicleMods','vehicleCapacity','vehicleIcon')) THEN
    RAISE EXCEPTION 'Legacy vehicle fields remain';
  END IF;
END $cleanup$;

-- 20261218173024 live_module_config
-- Read the exact live configuration without stripping permissions or links.
create or replace function public.live_module_config(p_revision integer,p_module uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare item jsonb;
begin
 if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege; end if;
 select m into strict item from mesa_private.active_scene a
 join public.scene_signal s on s.singleton and s.revision=p_revision
 cross join lateral jsonb_array_elements(a.modules) m
 where a.singleton and m->>'id'=p_module::text;
 return item;
end $$;
revoke all on function public.live_module_config(integer,uuid) from public,anon;
grant execute on function public.live_module_config(integer,uuid) to authenticated;

-- 20261218173124 edit_live_module
create or replace function public.edit_live_module(p_revision integer,p_module uuid,p_config jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare live mesa_private.active_scene; d mesa_private.scene_drafts; item jsonb; pos int; dp int; k text; v jsonb; next_draft jsonb; delta jsonb; removed text[];
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege; end if;
 perform from public.scene_signal where singleton and revision=p_revision for update;
 if not found then raise exception 'A cena mudou. Reabra o módulo.' using errcode='40001'; end if;
 select * into strict live from mesa_private.active_scene where singleton for update;
 select ord-1,m into strict pos,item from jsonb_array_elements(live.modules) with ordinality t(m,ord) where m->>'id'=p_module::text;
 if jsonb_typeof(p_config) is distinct from 'object' or p_config->'id' is distinct from item->'id' or p_config->'kind' is distinct from item->'kind' then raise invalid_parameter_value; end if;
 -- Structural network changes and link changes require dedicated state reconciliation.
 foreach k in array array['owner','ref','nodes','edges'] loop
 if p_config->k is distinct from item->k then raise exception 'Alteração estrutural indisponível durante a cena.' using errcode='22023'; end if;
 end loop;
 for k,v in select field,value from mesa_private.scene_states where module_id=p_module loop
 perform mesa_private.check_scene_value(p_config,k,v);
 end loop;
 select * into strict d from mesa_private.scene_drafts where id=live.source for update;
 select ord-1 into dp from jsonb_array_elements(d.modules) with ordinality t(m,ord) where m->>'id'=p_module::text and m->>'kind'=item->>'kind';
 select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into delta from jsonb_each(p_config) where item->key is distinct from value;
 select coalesce(array_agg(key),'{}'::text[]) into removed from jsonb_object_keys(item) key where not p_config ? key;
 next_draft:=d.modules;
 if dp is not null then next_draft:=jsonb_set(next_draft,array[dp::text],((next_draft->dp)-removed)||delta); end if;
 -- Reuse the canonical validator for the live configuration as well as the draft.
 -- A temporary draft update is rolled back by a nested exception block.
 begin
 perform public.save_scene(d.id,d.version,d.name,d.notes,jsonb_set(live.modules,array[pos::text],p_config));
 raise exception using errcode='ZX001',message='validation complete';
 exception when sqlstate 'ZX001' then null;
 end;
 if dp is not null then perform public.save_scene(d.id,d.version,d.name,d.notes,next_draft); end if;
 update mesa_private.active_scene set modules=jsonb_set(modules,array[pos::text],p_config) where singleton;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;
revoke all on function public.edit_live_module(integer,uuid,jsonb) from public,anon;
grant execute on function public.edit_live_module(integer,uuid,jsonb) to authenticated;

-- 20261218174524 reconcile_live_network_nodes
create or replace function public.edit_live_module(p_revision integer,p_module uuid,p_config jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare live mesa_private.active_scene; d mesa_private.scene_drafts; item jsonb; pos int; dp int; k text; v jsonb; next_draft jsonb; delta jsonb; removed text[];
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege; end if;
 perform from public.scene_signal where singleton and revision=p_revision for update;
 if not found then raise exception 'A cena mudou. Reabra o módulo.' using errcode='40001'; end if;
 select * into strict live from mesa_private.active_scene where singleton for update;
 select ord-1,m into strict pos,item from jsonb_array_elements(live.modules) with ordinality t(m,ord) where m->>'id'=p_module::text;
 if jsonb_typeof(p_config) is distinct from 'object' or p_config->'id' is distinct from item->'id' or p_config->'kind' is distinct from item->'kind' then raise invalid_parameter_value; end if;
 -- Linked identities remain immutable during configuration edits.
 foreach k in array array['owner','ref'] loop
 if p_config->k is distinct from item->k then raise exception 'Alteração estrutural indisponível durante a cena.' using errcode='22023'; end if;
 end loop;
 for k,v in select field,value from mesa_private.scene_states where module_id=p_module loop
 perform mesa_private.check_scene_value(p_config,k,v);
 end loop;
 select * into strict d from mesa_private.scene_drafts where id=live.source for update;
 select ord-1 into dp from jsonb_array_elements(d.modules) with ordinality t(m,ord) where m->>'id'=p_module::text and m->>'kind'=item->>'kind';
 select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into delta from jsonb_each(p_config) where item->key is distinct from value;
 select coalesce(array_agg(key),'{}'::text[]) into removed from jsonb_object_keys(item) key where not p_config ? key;
 next_draft:=d.modules;
 if dp is not null then next_draft:=jsonb_set(next_draft,array[dp::text],((next_draft->dp)-removed)||delta); end if;
 -- Reuse the canonical validator for the live configuration as well as the draft.
 -- A temporary draft update is rolled back by a nested exception block.
 begin
 perform public.save_scene(d.id,d.version,d.name,d.notes,jsonb_set(live.modules,array[pos::text],p_config));
 raise exception using errcode='ZX001',message='validation complete';
 exception when sqlstate 'ZX001' then null;
 end;
 if dp is not null then perform public.save_scene(d.id,d.version,d.name,d.notes,next_draft); end if;
 if item->>'kind'='net' then
   delete from mesa_private.network_state s where s.module_id=p_module
     and not exists(select from jsonb_array_elements(p_config->'nodes') n where (n->>'id')::uuid=s.node_id);
   insert into mesa_private.network_state(module_id,node_id,status)
     select p_module,(n->>'id')::uuid,coalesce(n->>'status','')
     from jsonb_array_elements(p_config->'nodes') n
     where not exists(select from mesa_private.network_state s where s.module_id=p_module and s.node_id=(n->>'id')::uuid);
 end if;
 update mesa_private.active_scene set modules=jsonb_set(modules,array[pos::text],p_config) where singleton;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;
revoke all on function public.edit_live_module(integer,uuid,jsonb) from public,anon;
grant execute on function public.edit_live_module(integer,uuid,jsonb) to authenticated;

-- 20261218175240 stable_scene_projection_identity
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
$function$;

-- 20261218175507 sync_live_module_visibility
create or replace function public.reveal_module(p_revision integer,p_module uuid,p_visible boolean)
returns void language plpgsql security definer set search_path='' as $$
declare live mesa_private.active_scene; draft mesa_private.scene_drafts; pos int; draft_pos int; item jsonb;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found or p_visible is null then raise insufficient_privilege; end if;
 perform from public.scene_signal where singleton and revision=p_revision for update;
 if not found then raise exception 'Cena alterada. Confira a visibilidade.' using errcode='40001'; end if;
 select * into strict live from mesa_private.active_scene where singleton for update;
 select ord-1,m into strict pos,item from jsonb_array_elements(live.modules) with ordinality t(m,ord) where m->>'id'=p_module::text;
 select * into strict draft from mesa_private.scene_drafts where id=live.source for update;
 select ord-1 into draft_pos from jsonb_array_elements(draft.modules) with ordinality t(m,ord)
 where m->>'id'=p_module::text and m->>'kind'=item->>'kind';
 if draft_pos is not null and draft.modules->draft_pos->'visible' is distinct from to_jsonb(p_visible) then
   update mesa_private.scene_drafts set modules=jsonb_set(modules,array[draft_pos::text,'visible'],to_jsonb(p_visible)),
     version=version+1,saved_at=clock_timestamp() where id=draft.id;
 end if;
 if item->'visible' is distinct from to_jsonb(p_visible) then
   update mesa_private.active_scene set modules=jsonb_set(modules,array[pos::text,'visible'],to_jsonb(p_visible)) where singleton;
 end if;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;

-- 20261218180444 counter_custom_label
CREATE OR REPLACE FUNCTION public.save_scene(p_id uuid, p_version integer, p_name text, p_notes text, p_modules jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m ? 'color' and (jsonb_typeof(m->'color') is distinct from 'string'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false)) then raise invalid_parameter_value;end if;
  if m->>'kind'='counter' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]?$'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false) or jsonb_typeof(m->'down') is distinct from 'boolean') then raise invalid_parameter_value;end if;
  if m ? 'countLabel' and (m->>'kind'<>'counter' or jsonb_typeof(m->'countLabel') is distinct from 'string' or length(m->>'countLabel')>160) then raise invalid_parameter_value; end if;
  if m->>'kind'='image' and not coalesce(mesa_private.check_sheet('portrait',m->'image') and length(m->>'image')>10,false) then raise invalid_parameter_value;end if;
  if m->>'kind'='npc' then
    if m->'capacity' is distinct from '3'::jsonb or jsonb_typeof(m->'traits') is distinct from 'object'
    or (m->'traits')-array['stat0','stat1','stat2','stat3','stat4'] <> '{}'::jsonb
    or exists(select from generate_series(0,4) i where not coalesce(mesa_private.check_sheet('_stat'||i,m->'traits'->('stat'||i)),false))
    then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='companion' and (m->>'owner' is null or jsonb_typeof(m->'ref') is distinct from 'string'
     or not (m->>'ref' ~ '^companion:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) then raise invalid_parameter_value;end if;
  if m->>'owner' is not null and (m->>'kind' not in ('companion','chase') or (m->>'owner')::uuid::text<>m->>'owner') then raise invalid_parameter_value;end if;

  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m ? 'abilities' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'abilities')<>'array' then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(m->'abilities') a where jsonb_typeof(a->'name') is distinct from 'string'
      or jsonb_typeof(a->'effect') is distinct from 'string' or (a ? 'color' and (jsonb_typeof(a->'color') is distinct from 'string' or not coalesce(a->>'color' ~ '^#[a-fA-F0-9]{6}$',false))) or length(a->>'name')>160 or length(a->>'effect')>20000)
      then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $function$
;

CREATE OR REPLACE FUNCTION mesa_private.scene_view(p_name text, p_modules jsonb, p_director boolean, p_character uuid, p_keep boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if jsonb_typeof(m->'color')='string' and m->>'color' ~ '^#[a-fA-F0-9]{6}$' then
    cfg:=cfg||jsonb_build_object('color',m->>'color');
  end if;
  if m->>'kind'='counter' then
    cfg:=cfg||jsonb_build_object('down',m->'down');
    if (p_director or mesa_private.scene_shows(m,'count')) and m ? 'countLabel' then cfg:=cfg||jsonb_build_object('countLabel',m->'countLabel'); end if;
  end if;
  if m->>'kind'='image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $function$
;

-- 20261218184615 ally_portrait_validation
CREATE OR REPLACE FUNCTION mesa_private.check_sheet(k text, v jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
 kind text:=split_part(k,':',1); item record; allowed text; upper_bound int;
begin
 if k is null or length(k)>80 then return false; end if;
 if k ~ '^(melee|contact|companion|weapon|advantage|item|experience|implant|condition):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or k in ('armor','deck','shield') then
   if v is null then return k like '%:%';end if;
   if jsonb_typeof(v)<>'object' then return false;end if;
   allowed:=case kind
    when 'melee' then 'name effect mods icon'
    when 'contact' then 'name bond aid flaw icon portrait'
    when 'companion' then 'name bond aid flaw icon portrait specialty stat0 stat1 stat2 stat3 stat4 maximum loss'
    when 'weapon' then 'name cc c m l factory mods capacity loaded reserve unit icon'
    when 'advantage' then 'name effect used icon color'
    when 'item' then 'name quantity effect icon stored'
    when 'experience' then 'name effect used type icon'
    when 'implant' then 'name category charge damaged used effect variant capacity upgradeUsed mods icon'
    when 'condition' then 'name active effect icon'
    when 'shield' then 'armored loss maximum'
    else 'name capacity effect mods frequency used upgradeUsed icon' end;
   if kind <> 'shield' then allowed := allowed || ' color'; end if;
   for item in select * from jsonb_each(v) loop
     if not item.key=any(string_to_array(allowed,' ')) or not coalesce(mesa_private.check_sheet('_'||item.key,item.value),false)
       then return false; end if;
   end loop;
   if kind='companion' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,3);end if;
   if kind='shield' then return coalesce((v->>'loss')::int,0)<=coalesce((v->>'maximum')::int,case when v->>'armored'='true' then 6 else 3 end);end if;
   return true;
 end if;
 if v is null then return false; end if;
 if k ~ '^order(weapon|contact|companion|condition|item|implant|experience|advantage)$' then
  return jsonb_typeof(v)='string' and length(v#>>'{}')<=60000 and (v#>>'{}') ~ '^(([a-z]+:[0-9a-f-]{36})(,[a-z]+:[0-9a-f-]{36})*)?$';
 end if;
 if k in ('breathMax','adrenalineMax','heroMax','evolutionMax','_maximum') then
   return jsonb_typeof(v)='number' and v::text ~ '^[1-9][0-9]?$';
 end if;
 -- Both legacy texts may contain 20,000 characters each.
 if k in ('_stored','vehicleHidden','deckHidden') then return jsonb_typeof(v)='boolean'; end if;
 if k='identityColor' then return jsonb_typeof(v)='string' and (v#>>'{}'='' or v#>>'{}' ~ '^#[0-9a-fA-F]{6}$');end if;
 if k in ('_color','vehicleColor') then return jsonb_typeof(v)='string' and (v#>>'{}' in ('','Violeta','Turquesa','Ouro','Rosa','Verde','Azul') or v#>>'{}' ~ '^#[0-9a-fA-F]{6}$');end if;
 if k in ('annotations','cyberAnnotations') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=42000; end if;
 if k='vehicleSpeed' then return v='""'::jsonb or (jsonb_typeof(v)='number' and v::text ~ '^[0-6]$');end if;
 if k ~ '^_stat[0-4]$' then return jsonb_typeof(v)='number' and v::text ~ '^[2-9]$';end if;
 if k in ('portrait','_portrait') then return jsonb_typeof(v)='string' and length(v#>>'{}')<=240000 and (v#>>'{}'='' or v#>>'{}' ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+={0,2}$');end if;
 if k = '_icon' then return jsonb_typeof(v)='string' and length(v#>>'{}')<=24; end if;
 if k in ('egoUsed','rupture','wounded','nervous','demoralized','distracted','afraid','exhausted','collapse',
 '_loaded','_active','_used','_damaged','_upgradeUsed','_armored') then return jsonb_typeof(v)='boolean';end if;
 if k in ('archetype','profile','job','mission','motto','flaw','motivation','equipment','storage','extraAmmo',
 'vehicle','vehicleType','vehicleDescription','cyberNotes','fashion','_bond','_aid','_flaw','_specialty','_name','_cc','_c','_m','_l','_factory','_mods','_capacity','_effect','_frequency') then
   return jsonb_typeof(v)='string' and length(v#>>'{}')<=20000;
 end if;
 if jsonb_typeof(v)='string' then
  return case k
   when 'age' then v#>>'{}' in ('','Jovem','Adulto','Idoso')
   when '_type' then v#>>'{}' in ('','Conquista','Cicatriz','Vínculo','Reputação')
   when '_unit' then v#>>'{}' in ('Pentes','Unidades')
   when '_variant' then v#>>'{}' in ('','Fábrica','Update','Jailbreak')
   when '_category' then v#>>'{}' in ('','Cérebro','Sistema Nervoso','Olhos','Coração','Braços','Mãos','Pernas','Corpo','Esqueleto','Pele')
   else false end;
 end if;
 upper_bound:=case
  when k='limit' then 12 when k in ('breath','adrenaline','evolution','_loss') then 99 when k='hero' then 2147483647
  when k in ('bullets','speed') then 6
  when k~'^stat[0-4][0-4]$' then 3
  when k in ('instability','ego','cash','charge','excess','_reserve','_quantity','_charge') then 2147483647
  else -1 end;
 return jsonb_typeof(v)='number' and v::text ~ '^[0-9]+$' and v::text::numeric<=upper_bound;
end $function$;

-- 20261218185904 scene_character_portraits
CREATE OR REPLACE FUNCTION public.save_scene(p_id uuid, p_version integer, p_name text, p_notes text, p_modules jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m ? 'color' and (jsonb_typeof(m->'color') is distinct from 'string'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false)) then raise invalid_parameter_value;end if;
  if m->>'kind'='counter' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]?$'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false) or jsonb_typeof(m->'down') is distinct from 'boolean') then raise invalid_parameter_value;end if;
  if m ? 'countLabel' and (m->>'kind'<>'counter' or jsonb_typeof(m->'countLabel') is distinct from 'string' or length(m->>'countLabel')>160) then raise invalid_parameter_value; end if;
  if m->>'kind'='image' and not coalesce(mesa_private.check_sheet('portrait',m->'image') and length(m->>'image')>10,false) then raise invalid_parameter_value;end if;
  if m->>'kind' in ('npc','enemy') and m ? 'image' and not coalesce(mesa_private.check_sheet('portrait',m->'image'),false) then raise invalid_parameter_value;end if;
  if m->>'kind'='npc' then
    if m->'capacity' is distinct from '3'::jsonb or jsonb_typeof(m->'traits') is distinct from 'object'
    or (m->'traits')-array['stat0','stat1','stat2','stat3','stat4'] <> '{}'::jsonb
    or exists(select from generate_series(0,4) i where not coalesce(mesa_private.check_sheet('_stat'||i,m->'traits'->('stat'||i)),false))
    then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='companion' and (m->>'owner' is null or jsonb_typeof(m->'ref') is distinct from 'string'
     or not (m->>'ref' ~ '^companion:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) then raise invalid_parameter_value;end if;
  if m->>'owner' is not null and (m->>'kind' not in ('companion','chase') or (m->>'owner')::uuid::text<>m->>'owner') then raise invalid_parameter_value;end if;

  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m ? 'abilities' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'abilities')<>'array' then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(m->'abilities') a where jsonb_typeof(a->'name') is distinct from 'string'
      or jsonb_typeof(a->'effect') is distinct from 'string' or (a ? 'color' and (jsonb_typeof(a->'color') is distinct from 'string' or not coalesce(a->>'color' ~ '^#[a-fA-F0-9]{6}$',false))) or length(a->>'name')>160 or length(a->>'effect')>20000)
      then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $function$
;
CREATE OR REPLACE FUNCTION mesa_private.scene_view(p_name text, p_modules jsonb, p_director boolean, p_character uuid, p_keep boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if jsonb_typeof(m->'color')='string' and m->>'color' ~ '^#[a-fA-F0-9]{6}$' then
    cfg:=cfg||jsonb_build_object('color',m->>'color');
  end if;
  if m->>'kind'='counter' then
    cfg:=cfg||jsonb_build_object('down',m->'down');
    if (p_director or mesa_private.scene_shows(m,'count')) and m ? 'countLabel' then cfg:=cfg||jsonb_build_object('countLabel',m->'countLabel'); end if;
  end if;
  if m->>'kind'='image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind' in ('npc','enemy') and (p_director or mesa_private.scene_shows(m,'image')) and m ? 'image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $function$
;

-- 20261218191705 recursive_scene_dividers
CREATE OR REPLACE FUNCTION public.set_scene_layout(p_revision integer, p_version integer, p_layout jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  live mesa_private.active_scene;
  keys text[];
  ident text;
  item record;
  modules text[];
  saved_version integer;
  colors jsonb;
begin
  perform 1 from mesa_private.memberships
    where user_id = auth.uid() and active and role = 'director' for share;
  if not found then raise insufficient_privilege; end if;
  perform 1 from public.scene_signal
    where singleton and revision = p_revision for update;
  if not found then
    raise exception 'A cena mudou. Reabra a organização.' using errcode = '40001';
  end if;
  select * into live from mesa_private.active_scene where singleton for update;
  if not found or live.source is null or live.layout_version is distinct from p_version then
    raise exception 'Organização alterada em outra janela. Atualize a cena.' using errcode = '40001';
  end if;

  if p_layout is not null and p_layout <> 'null'::jsonb then
    if jsonb_typeof(p_layout) <> 'object'
       or jsonb_typeof(p_layout->'dividers') is distinct from 'object'
       or not (p_layout ? 'tree')
       or length(p_layout::text) > 250000 then
      raise exception 'Organização inválida.' using errcode = '22023';
    end if;
    keys := mesa_private.scene_layout_ids(p_layout->'tree');
    if cardinality(keys) <> (select count(distinct x) from unnest(keys) x) then
      raise exception 'Cartões duplicados na organização.' using errcode = '22023';
    end if;
    select coalesce(array_agg(m->>'id'),'{}'::text[]) into modules
      from jsonb_array_elements(live.modules) m;
    for item in select key, value from jsonb_each(p_layout->'dividers') loop
      if item.key !~ '^divider:[0-9a-fA-F-]{36}$'
         or jsonb_typeof(item.value) <> 'string'
         or length(item.value #>> '{}') > 160
         or not (item.key = any(keys)) then
        raise exception 'Divisor inválido.' using errcode = '22023';
      end if;
    end loop;
    colors := coalesce(p_layout->'dividerColors','{}'::jsonb);
    if jsonb_typeof(colors) <> 'object' then
      raise exception 'Cores de divisores inválidas.' using errcode = '22023';
    end if;
    for item in select key, value from jsonb_each(colors) loop
      if not (p_layout->'dividers' ? item.key)
        or jsonb_typeof(item.value) <> 'string'
        or (item.value #>> '{}') !~ '^#[0-9a-fA-F]{6}$' then
        raise exception 'Cor de divisor inválida.' using errcode = '22023';
      end if;
    end loop;
    if (select count(*) from jsonb_object_keys(p_layout->'dividers')) > 100 then
      raise exception 'Divisores demais.' using errcode = '22023';
    end if;
    foreach ident in array keys loop
      if ident like 'divider:%' then
        if not (p_layout->'dividers' ? ident) then
          raise exception 'Divisor não registrado.' using errcode = '22023';
        end if;
      elsif not ident = any(modules) then
        raise exception 'Cartão inexistente no layout.' using errcode = '22023';
      end if;
    end loop;
    p_layout := jsonb_build_object('tree',p_layout->'tree','dividers',p_layout->'dividers','dividerColors',colors);
  else
    p_layout := null;
  end if;

  update mesa_private.active_scene
    set layout = p_layout, layout_version = layout_version + 1
    where singleton
    returning layout_version into saved_version;

  insert into mesa_private.scene_layouts(scene_id,layout,version)
    values(live.source,p_layout,saved_version)
    on conflict(scene_id) do update
      set layout = excluded.layout, version = excluded.version;

  update public.scene_signal set seq = seq + 1 where singleton;
  return saved_version;
end
$function$;

commit;

begin;

CREATE OR REPLACE FUNCTION mesa_private.scene_view(p_name text, p_modules jsonb, p_director boolean, p_character uuid, p_keep boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end || case when jsonb_typeof(a->'icon')='string' and a->>'icon' ~ '^gi[0-9]{1,5}$' then jsonb_build_object('icon',a->>'icon') else '{}'::jsonb end order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if jsonb_typeof(m->'color')='string' and m->>'color' ~ '^#[a-fA-F0-9]{6}$' then
    cfg:=cfg||jsonb_build_object('color',m->>'color');
  end if;
  if m->>'kind'='counter' then
    cfg:=cfg||jsonb_build_object('down',m->'down');
    if (p_director or mesa_private.scene_shows(m,'count')) and m ? 'countLabel' then cfg:=cfg||jsonb_build_object('countLabel',m->'countLabel'); end if;
  end if;
  if m->>'kind'='image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind' in ('npc','enemy') and (p_director or mesa_private.scene_shows(m,'image')) and m ? 'image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $function$;

commit;

begin;

CREATE OR REPLACE FUNCTION mesa_private.scene_view(p_name text, p_modules jsonb, p_director boolean, p_character uuid, p_keep boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end || case when jsonb_typeof(a->'icon')='string' and a->>'icon' ~ '^gi[0-9]{1,5}$' then jsonb_build_object('icon',a->>'icon') else '{}'::jsonb end || case when a ? 'cost' then jsonb_build_object('cost',case when jsonb_typeof(a->'cost')='number' then greatest(0,least(12,trunc((a->>'cost')::numeric))) else 0 end) else '{}'::jsonb end order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if jsonb_typeof(m->'color')='string' and m->>'color' ~ '^#[a-fA-F0-9]{6}$' then
    cfg:=cfg||jsonb_build_object('color',m->>'color');
  end if;
  if m->>'kind'='counter' then
    cfg:=cfg||jsonb_build_object('down',m->'down');
    if (p_director or mesa_private.scene_shows(m,'count')) and m ? 'countLabel' then cfg:=cfg||jsonb_build_object('countLabel',m->'countLabel'); end if;
  end if;
  if m->>'kind'='image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind' in ('npc','enemy') and (p_director or mesa_private.scene_shows(m,'image')) and m ? 'image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $function$;

commit;

begin;

CREATE OR REPLACE FUNCTION mesa_private.scene_view(p_name text, p_modules jsonb, p_director boolean, p_character uuid, p_keep boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end || case when jsonb_typeof(a->'icon')='string' and a->>'icon' ~ '^gi[0-9]{1,5}$' then jsonb_build_object('icon',a->>'icon') else '{}'::jsonb end || case when a ? 'cost' then jsonb_build_object('cost',case when jsonb_typeof(a->'cost')='number' then greatest(0,least(3,trunc((a->>'cost')::numeric))) else 0 end) else '{}'::jsonb end order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if jsonb_typeof(m->'color')='string' and m->>'color' ~ '^#[a-fA-F0-9]{6}$' then
    cfg:=cfg||jsonb_build_object('color',m->>'color');
  end if;
  if m->>'kind'='counter' then
    cfg:=cfg||jsonb_build_object('down',m->'down');
    if (p_director or mesa_private.scene_shows(m,'count')) and m ? 'countLabel' then cfg:=cfg||jsonb_build_object('countLabel',m->'countLabel'); end if;
  end if;
  if m->>'kind'='image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind' in ('npc','enemy') and (p_director or mesa_private.scene_shows(m,'image')) and m ? 'image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $function$;

commit;

begin;

-- The JSON stores one-based positions, never runtime state or Adrenalina.
CREATE OR REPLACE FUNCTION mesa_private.special_breath_positions(m jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(n order by n), '[]'::jsonb)
 from (
   select distinct trunc(n) as n
   from (
     select case when jsonb_typeof(v)='number' then (v#>>'{}')::numeric end as n
     from jsonb_array_elements(case when jsonb_typeof(m->'specialBreath')='array' then m->'specialBreath' else '[]'::jsonb end) t(v)
   ) positions
   where n >= 1 and n <= mesa_private.scene_limit(m,'breath') and n = trunc(n)
 ) valid
$function$;
revoke all on function mesa_private.special_breath_positions(jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_scene(p_id uuid, p_version integer, p_name text, p_notes text, p_modules jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m ? 'color' and (jsonb_typeof(m->'color') is distinct from 'string'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false)) then raise invalid_parameter_value;end if;
  if m->>'kind'='counter' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]?$'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false) or jsonb_typeof(m->'down') is distinct from 'boolean') then raise invalid_parameter_value;end if;
  if m ? 'countLabel' and (m->>'kind'<>'counter' or jsonb_typeof(m->'countLabel') is distinct from 'string' or length(m->>'countLabel')>160) then raise invalid_parameter_value; end if;
  if m->>'kind'='image' and not coalesce(mesa_private.check_sheet('portrait',m->'image') and length(m->>'image')>10,false) then raise invalid_parameter_value;end if;
  if m->>'kind' in ('npc','enemy') and m ? 'image' and not coalesce(mesa_private.check_sheet('portrait',m->'image'),false) then raise invalid_parameter_value;end if;
  if m->>'kind'='npc' then
    if m->'capacity' is distinct from '3'::jsonb or jsonb_typeof(m->'traits') is distinct from 'object'
    or (m->'traits')-array['stat0','stat1','stat2','stat3','stat4'] <> '{}'::jsonb
    or exists(select from generate_series(0,4) i where not coalesce(mesa_private.check_sheet('_stat'||i,m->'traits'->('stat'||i)),false))
    then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='companion' and (m->>'owner' is null or jsonb_typeof(m->'ref') is distinct from 'string'
     or not (m->>'ref' ~ '^companion:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) then raise invalid_parameter_value;end if;
  if m->>'owner' is not null and (m->>'kind' not in ('companion','chase') or (m->>'owner')::uuid::text<>m->>'owner') then raise invalid_parameter_value;end if;

  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m ? 'abilities' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'abilities')<>'array' then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(m->'abilities') a where jsonb_typeof(a->'name') is distinct from 'string'
      or jsonb_typeof(a->'effect') is distinct from 'string' or (a ? 'color' and (jsonb_typeof(a->'color') is distinct from 'string' or not coalesce(a->>'color' ~ '^#[a-fA-F0-9]{6}$',false))) or length(a->>'name')>160 or length(a->>'effect')>20000)
      then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  if m ? 'specialBreath' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'specialBreath') is distinct from 'array' then raise invalid_parameter_value; end if;
    if jsonb_array_length(m->'specialBreath') <> jsonb_array_length(mesa_private.special_breath_positions(m)) then raise invalid_parameter_value; end if;
  end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $function$;

CREATE OR REPLACE FUNCTION mesa_private.scene_view(p_name text, p_modules jsonb, p_director boolean, p_character uuid, p_keep boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  -- Same visibility as the legacy ability field. Never project arbitrary object properties.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'ability')) and jsonb_typeof(m->'abilities')='array' then
    cfg:=cfg||jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end || case when jsonb_typeof(a->'icon')='string' and a->>'icon' ~ '^gi[0-9]{1,5}$' then jsonb_build_object('icon',a->>'icon') else '{}'::jsonb end || case when a ? 'cost' then jsonb_build_object('cost',case when jsonb_typeof(a->'cost')='number' then greatest(0,least(3,trunc((a->>'cost')::numeric))) else 0 end) else '{}'::jsonb end order by ord)
     from jsonb_array_elements(m->'abilities') with ordinality t(a,ord)),'[]'::jsonb));
  end if;
  if jsonb_typeof(m->'color')='string' and m->>'color' ~ '^#[a-fA-F0-9]{6}$' then
    cfg:=cfg||jsonb_build_object('color',m->>'color');
  end if;
  -- Special boxes share the visibility of the breath state, not of abilities.
  if m->>'kind'='enemy' and (p_director or mesa_private.scene_shows(m,'breath')) and m ? 'specialBreath' then
    cfg:=cfg||jsonb_build_object('specialBreath',mesa_private.special_breath_positions(m));
  end if;
  if m->>'kind'='counter' then
    cfg:=cfg||jsonb_build_object('down',m->'down');
    if (p_director or mesa_private.scene_shows(m,'count')) and m ? 'countLabel' then cfg:=cfg||jsonb_build_object('countLabel',m->'countLabel'); end if;
  end if;
  if m->>'kind'='image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind' in ('npc','enemy') and (p_director or mesa_private.scene_shows(m,'image')) and m ? 'image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $function$;

commit;

-- 044_model_item_edit
begin;

-- Reuse the scene validator without creating any scene records.
CREATE OR REPLACE FUNCTION mesa_private.validate_scene_modules(p_modules jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare m jsonb; k text; ids uuid[]:='{}'; mid uuid;
begin
 if jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value; end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m ? 'color' and (jsonb_typeof(m->'color') is distinct from 'string'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false)) then raise invalid_parameter_value;end if;
  if m->>'kind'='counter' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]?$'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false) or jsonb_typeof(m->'down') is distinct from 'boolean') then raise invalid_parameter_value;end if;
  if m ? 'countLabel' and (m->>'kind'<>'counter' or jsonb_typeof(m->'countLabel') is distinct from 'string' or length(m->>'countLabel')>160) then raise invalid_parameter_value; end if;
  if m->>'kind'='image' and not coalesce(mesa_private.check_sheet('portrait',m->'image') and length(m->>'image')>10,false) then raise invalid_parameter_value;end if;
  if m->>'kind' in ('npc','enemy') and m ? 'image' and not coalesce(mesa_private.check_sheet('portrait',m->'image'),false) then raise invalid_parameter_value;end if;
  if m->>'kind'='npc' then
    if m->'capacity' is distinct from '3'::jsonb or jsonb_typeof(m->'traits') is distinct from 'object'
    or (m->'traits')-array['stat0','stat1','stat2','stat3','stat4'] <> '{}'::jsonb
    or exists(select from generate_series(0,4) i where not coalesce(mesa_private.check_sheet('_stat'||i,m->'traits'->('stat'||i)),false))
    then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='companion' and (m->>'owner' is null or jsonb_typeof(m->'ref') is distinct from 'string'
     or not (m->>'ref' ~ '^companion:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) then raise invalid_parameter_value;end if;
  if m->>'owner' is not null and (m->>'kind' not in ('companion','chase') or (m->>'owner')::uuid::text<>m->>'owner') then raise invalid_parameter_value;end if;

  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m ? 'abilities' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'abilities')<>'array' then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(m->'abilities') a where jsonb_typeof(a->'name') is distinct from 'string'
      or jsonb_typeof(a->'effect') is distinct from 'string' or (a ? 'color' and (jsonb_typeof(a->'color') is distinct from 'string' or not coalesce(a->>'color' ~ '^#[a-fA-F0-9]{6}$',false))) or length(a->>'name')>160 or length(a->>'effect')>20000)
      then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  if m ? 'specialBreath' then
    if m->>'kind'<>'enemy' or jsonb_typeof(m->'specialBreath') is distinct from 'array' then raise invalid_parameter_value; end if;
    if jsonb_array_length(m->'specialBreath') <> jsonb_array_length(mesa_private.special_breath_positions(m)) then raise invalid_parameter_value; end if;
  end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
end $function$;
revoke all on function mesa_private.validate_scene_modules(jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_scene(p_id uuid, p_version integer, p_name text, p_notes text, p_modules jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d mesa_private.scene_drafts;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 perform mesa_private.validate_scene_modules(p_modules);
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $function$;

CREATE OR REPLACE FUNCTION public.models(p_action text DEFAULT 'list'::text, p_data jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare model jsonb:=p_data->'item'; 
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege;end if;
 if p_action='add' then
  if jsonb_typeof(model) is distinct from 'object' or length(model::text)>2000000 or model->>'kind'='companion' then raise invalid_parameter_value;end if;
  perform mesa_private.validate_scene_modules(jsonb_build_array(model));
  insert into mesa_private.templates(id,name,item,folder,tags) values((p_data->>'id')::uuid,p_data->>'name',model,coalesce(p_data->>'folder',''),coalesce(p_data->>'tags','')) on conflict do nothing;
 elsif p_action='use' then
  update mesa_private.templates set used=now() where id=(p_data->>'id')::uuid;
 elsif p_action='edit_item' then
  if jsonb_typeof(model) is distinct from 'object' or length(model::text)>2000000 or model->>'kind'='companion' then raise invalid_parameter_value;end if;
  perform mesa_private.validate_scene_modules(jsonb_build_array(model));
  -- Replace only the saved template, retaining metadata, identity and optimistic locking.
  update mesa_private.templates set item=model,version=version+1
   where id=(p_data->>'id')::uuid and version=(p_data->>'version')::int
     and item->>'kind'=model->>'kind' and item->>'id'=model->>'id'
     and (item->>'fragment') is not distinct from (model->>'fragment');
  if not found then raise exception 'Modelo alterado em outra janela.' using errcode='40001';end if;
 elsif p_action='edit' then
  if p_data ? 'identity' then
   if jsonb_typeof(p_data->'identity') is distinct from 'object' or coalesce(p_data->'identity'->>'icon','') !~ '^(gi[0-9]{1,5})?$' or coalesce(p_data->'identity'->>'color','') !~ '^(#[0-9a-fA-F]{6})?$' then raise invalid_parameter_value; end if;
  end if;
  update mesa_private.templates set item=case when p_data ? 'identity' then (item - 'icon' - 'color') || jsonb_strip_nulls(jsonb_build_object('icon',nullif(p_data->'identity'->>'icon',''),'color',nullif(p_data->'identity'->>'color',''))) else item end,version=version+1,name=p_data->>'name',folder=p_data->>'folder',tags=p_data->>'tags',favorite=(p_data->>'favorite')::boolean,archived=(p_data->>'archived')::boolean
   where id=(p_data->>'id')::uuid and version=(p_data->>'version')::int;
  if not found then raise exception 'Modelo alterado em outra janela.' using errcode='40001';end if;
 elsif p_action is distinct from 'list' then raise invalid_parameter_value;end if;
 return coalesce((select jsonb_agg(t order by favorite desc,used desc nulls last,name) from mesa_private.templates t),'[]');
end $function$
;

commit;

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

-- 046 · Testes coletivos. Prazos absolutos, inclusive após reconexão.
alter table mesa_private.tests add column if not exists join_until timestamptz;
alter table mesa_private.entries add column if not exists edit_until timestamptz;
alter table mesa_private.roll_plan add column if not exists replaces uuid;
create index if not exists collective_attempts on public.roll_events(test_id,character_id,seq)
 where test_id is not null and version=1;

-- Concede uma janela de transição aos testes em curso da versão anterior.
update mesa_private.tests set join_until=now()+interval '30 seconds'
 where ended is null and join_until is null;

-- Materializa o encerramento na próxima leitura. O relógio do servidor também
-- é verificado no comando de rolagem, mesmo que todos saiam da mesa.
create or replace function mesa_private.close_due_tests() returns void
language plpgsql security invoker set search_path='' as $$
declare item mesa_private.tests; deadline timestamptz; stamp timestamptz:=clock_timestamp();
begin
 for item in select t.* from mesa_private.tests t where t.ended is null
  and not exists(select from mesa_private.entries e where e.test_id=t.id and not e.completed
    and coalesce(e.edit_until,t.join_until,t.started+interval '30 seconds')>stamp)
  order by t.id for update
 loop
  -- Recheck after acquiring the same test lock as roll_command.
  select max(coalesce(e.edit_until,item.join_until,item.started+interval '30 seconds'))
   into deadline from mesa_private.entries e where e.test_id=item.id and not e.completed;
  if deadline is null or deadline<=stamp then
   update mesa_private.tests set ended=coalesce(deadline,stamp) where id=item.id;
  end if;
 end loop;
end $$;
revoke all on function mesa_private.close_due_tests() from public,anon,authenticated;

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

CREATE OR REPLACE FUNCTION public.roll_command(p_actor uuid, p_request uuid, p_params jsonb, p_result jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 plan mesa_private.roll_plan; ep uuid; t mesa_private.tests; entry mesa_private.entries; m mesa_private.memberships; r mesa_private.roll_receipts; h public.roll_events; e public.roll_events;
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
   select * into strict t from mesa_private.tests where id=plan.test_id for share;
   select * into entry from mesa_private.entries where test_id=t.id and character_id=m.character_id for update;
   if not found or (fresh and entry.roll_id is distinct from plan.replaces)
      or (not fresh and entry.roll_id is distinct from h.roll_id)
   then return '{"error":"O resultado do teste mudou. Atualize a sessão."}';end if;
   -- A perda obrigatória continua resolvível após o prazo, sem reabrir a participação.
   if action<>'lose' and (t.ended is not null or entry.completed or
      coalesce(entry.edit_until,t.join_until,t.started+interval '30 seconds')<=clock_timestamp())
   then return '{"error":"Tempo do teste encerrado."}';end if;
   ep:=t.episode_id;
 end if;
 if p_result is null then return jsonb_build_object('head',h.result); end if;
 insert into public.roll_events(episode_id,test_id,skill_label,actor,character_id,author,roll_id,version,step,result,duration,at)
 values(ep,plan.test_id,plan.label,p_actor,m.character_id,coalesce((select name from public.characters where id=m.character_id),'Diretor'),
 case when fresh then gen_random_uuid() else h.roll_id end,case when fresh then 1 else h.version+1 end,
 action,p_result,case action when 'roulette' then 5000
 when 'coin' then 1200 when 'lose' then 0 else 550 end,clock_timestamp()) returning * into e;
 if action='roulette' then update public.roulette_call set expires_at=clock_timestamp() where id=p_request;end if;
 if plan.test_id is not null then
  update mesa_private.entries set roll_id=e.roll_id,edit_until=case
    when action='lose' then edit_until else e.at+interval '15 seconds' end
   where test_id=plan.test_id and character_id=m.character_id;
  update public.session_signal set seq=seq+1 where singleton=true;
 end if;
 insert into mesa_private.roll_receipts values(p_actor,p_request,p_params,e.seq);
 return jsonb_build_object('event',e);
end $function$;

CREATE OR REPLACE FUNCTION public.session_view(p_archive boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 VOLATILE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m mesa_private.memberships;
begin
 select * into m from mesa_private.memberships where user_id=auth.uid() and active;
 if not found then raise insufficient_privilege;end if;
 perform mesa_private.close_due_tests();
 return jsonb_build_object('server_now',clock_timestamp(),'episodes',coalesce((select jsonb_agg(case when m.role='director' then to_jsonb(s) else to_jsonb(s)-'notes' end order by started desc) from mesa_private.episodes s where s.deleted_at is null),'[]'),
 'tests',coalesce((select jsonb_agg(to_jsonb(t)||jsonb_build_object('entries',(select jsonb_agg(jsonb_build_object('id',e.character_id,'completed',e.completed or t.ended is not null or
   coalesce(e.edit_until,t.join_until,t.started+interval '30 seconds')<=statement_timestamp(),
   'deadline',coalesce(e.edit_until,t.join_until,t.started+interval '30 seconds'),
   'previous',case when p_archive and e.roll_id is not null then
    (select jsonb_agg(r.roll_id order by r.seq desc) from public.roll_events r
     where r.test_id=t.id and r.character_id=e.character_id and r.version=1 and r.roll_id<>e.roll_id) end,
   'event',
 (select to_jsonb(r) from public.roll_events r where r.roll_id=e.roll_id order by r.version desc limit 1)) order by e.character_id)
 from mesa_private.entries e where e.test_id=t.id)) order by t.started desc)
 from mesa_private.tests t where (p_archive or t.ended is null) and (m.role='director' or exists(select from mesa_private.entries where test_id=t.id and character_id=m.character_id))),'[]'));
end $function$;
revoke all on function public.roll_command(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.roll_command(uuid,uuid,jsonb,jsonb) to service_role;
revoke all on function public.session_view(boolean),public.session_action(text,uuid,jsonb) from public,anon;
grant execute on function public.session_view(boolean),public.session_action(text,uuid,jsonb) to authenticated;

-- 047 · Pressão da mesa. Os marcos são lembretes, sem efeitos automáticos.
-- The existing singleton is readable by members through RLS and already in Realtime.
alter table public.session_signal
 add column if not exists pressure smallint not null default 0 check (pressure between 0 and 12),
 add column if not exists pressure_revision bigint not null default 0;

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
 elsif p_action='pressure' then
  -- Only the Director can reach this branch. One step, one signal, no sheet edits.
  if jsonb_typeof(p_data->'value') is distinct from 'number'
     or (p_data->>'value') !~ '^(0|[1-9]|1[012])$'
     or jsonb_typeof(p_data->'revision') is distinct from 'number' then
   raise invalid_parameter_value;
  end if;
  update public.session_signal
     set pressure=(p_data->>'value')::smallint,
         pressure_revision=pressure_revision+1, seq=seq+1
   where singleton and pressure_revision=(p_data->>'revision')::bigint
     and abs(pressure-(p_data->>'value')::smallint)=1;
  if not found then
   raise exception 'A Pressão mudou. Confira o nível atual.' using errcode='40001';
  end if;
  return;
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

CREATE OR REPLACE FUNCTION public.session_sync(p_archive boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m mesa_private.memberships; recent jsonb:='[]';
begin
 select * into m from mesa_private.memberships where user_id=auth.uid() and active;
 if not found then raise insufficient_privilege;end if;
 if m.role='director' then
   select coalesce(jsonb_agg(s.character_id),'[]') into recent
   from mesa_private.seen s join mesa_private.memberships a on a.user_id=s.account and a.character_id=s.character_id
   where a.active and s.at > now()-interval '90 seconds';
 else
   insert into mesa_private.seen as s values(m.user_id,m.character_id,now())
   on conflict(account) do update set character_id=excluded.character_id,at=excluded.at
   where s.at < now()-interval '20 seconds' or s.character_id<>excluded.character_id;
 end if;
 return public.session_view(p_archive)||jsonb_build_object('recent',recent) ||
   (select jsonb_build_object('pressure',pressure,'pressure_revision',pressure_revision)
      from public.session_signal where singleton);
end $function$;

CREATE OR REPLACE FUNCTION mesa_private.game_data()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object(
 'pressure',(select pressure from public.session_signal where singleton),
 'episodes',coalesce((select jsonb_agg(e order by id) from mesa_private.episodes e),'[]'),
 'tests',coalesce((select jsonb_agg(e order by id) from mesa_private.tests e),'[]'),
 'entries',coalesce((select jsonb_agg(e order by test_id,character_id) from mesa_private.entries e),'[]'),
 'templates',coalesce((select jsonb_agg(e order by id) from mesa_private.templates e),'[]'),
 'invasion',coalesce((select jsonb_agg(e order by id) from mesa_private.invasion e),'[]'),
 'characters',coalesce((select jsonb_agg(c order by c.id) from public.characters c),'[]'),
 'fields',coalesce((select jsonb_agg(f order by f.character_id,f.field) from public.sheet_fields f),'[]'),
 'drafts',coalesce((select jsonb_agg(d order by d.id) from mesa_private.scene_drafts d),'[]'),
 'active',(select to_jsonb(a) from mesa_private.active_scene a),
 'states',coalesce((select jsonb_agg(s order by s.module_id,s.field) from mesa_private.scene_states s),'[]'),
 'network',coalesce((select jsonb_agg(n order by n.module_id,n.node_id) from mesa_private.network_state n),'[]'),
 'notes',coalesce((select jsonb_agg(n order by n.id) from mesa_private.director_notes n),'[]'),
 'rolls',coalesce((select jsonb_agg(e order by e.seq) from public.roll_events e),'[]'))
$function$;

CREATE OR REPLACE FUNCTION public.restore_game(p_copy jsonb, p_before uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare data jsonb; ref uuid; stats jsonb; backup mesa_private.game_copies;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for update;
 if not found then raise insufficient_privilege;end if;
 if p_copy->>'format' is distinct from 'mnemosyne-game' or p_copy->>'version' is distinct from '2' or jsonb_typeof(p_copy->'data') is distinct from 'string' then raise invalid_parameter_value;end if;
 ref:=(p_copy->>'id')::uuid;
 select * into backup from mesa_private.game_copies where id=ref for update;
 if not found or backup.fingerprint is distinct from sha256(convert_to(p_copy->>'data','UTF8')) then raise exception 'Arquivo alterado ou de outra campanha.' using errcode='22023';end if;
 if backup.imported_at is not null then raise exception 'Esta cópia já foi restaurada.' using errcode='40001';end if;
 data:=(p_copy->>'data')::jsonb;
 select jsonb_object_agg(key,jsonb_array_length(value)) into stats from jsonb_each(data) where jsonb_typeof(value)='array';
 if p_before is null then return stats; end if;
 lock table public.characters,public.sheet_fields,public.roll_events,mesa_private.scene_drafts,mesa_private.active_scene,mesa_private.scene_states,mesa_private.network_state,public.scene_signal,public.session_signal,mesa_private.episodes,mesa_private.tests,mesa_private.entries,mesa_private.templates,mesa_private.invasion in share row exclusive mode;
 if p_before=ref or not exists(select from mesa_private.game_copies where id=p_before and fingerprint=sha256(convert_to(mesa_private.game_data()::text,'UTF8'))) then
 raise exception 'A mesa mudou. Exporte uma nova cópia preventiva.' using errcode='40001';end if;
 -- Restore by immutable IDs. No account changes, no history truncation or deletion of newer characters.
 insert into public.characters as t select * from jsonb_populate_recordset(null::public.characters,data->'characters')
 on conflict(id) do update set name=excluded.name,version=t.version+1,updated_at=now();
 insert into public.sheet_fields as t select * from jsonb_populate_recordset(null::public.sheet_fields,data->'fields')
 on conflict(character_id,field) do update set value=excluded.value,version=t.version+1;
 insert into mesa_private.scene_drafts as t select * from jsonb_populate_recordset(null::mesa_private.scene_drafts,data->'drafts')
 on conflict(id) do update set name=excluded.name,notes=excluded.notes,modules=excluded.modules,version=t.version+1,saved_at=now();
 insert into mesa_private.director_notes select * from jsonb_populate_recordset(null::mesa_private.director_notes,data->'notes')
 on conflict(id) do update set body=excluded.body;
 insert into public.roll_events overriding system value select * from jsonb_populate_recordset(null::public.roll_events,data->'rolls')
 on conflict(id) do nothing;
 delete from mesa_private.active_scene where singleton;
 delete from mesa_private.scene_states where module_id is not null;
 delete from mesa_private.network_state where module_id is not null;
 if data->'active'<>'null'::jsonb then
 insert into mesa_private.active_scene select * from jsonb_populate_record(null::mesa_private.active_scene,data->'active');
 insert into mesa_private.scene_states select * from jsonb_populate_recordset(null::mesa_private.scene_states,data->'states');
 insert into mesa_private.network_state select * from jsonb_populate_recordset(null::mesa_private.network_state,data->'network');
 end if;
 -- Closed sessions and official results are append-only. Do not reopen past tests.
 insert into mesa_private.episodes select * from jsonb_populate_recordset(null::mesa_private.episodes,data->'episodes') on conflict do nothing;
 insert into mesa_private.tests select * from jsonb_populate_recordset(null::mesa_private.tests,data->'tests') on conflict do nothing;
 insert into mesa_private.entries select * from jsonb_populate_recordset(null::mesa_private.entries,data->'entries') on conflict do nothing;
 insert into mesa_private.invasion select * from jsonb_populate_recordset(null::mesa_private.invasion,data->'invasion') on conflict do nothing;
 insert into mesa_private.templates as t select * from jsonb_populate_recordset(null::mesa_private.templates,data->'templates')
 on conflict(id) do update set version=t.version+1,name=excluded.name,folder=excluded.folder,tags=excluded.tags,favorite=excluded.favorite,archived=excluded.archived,item=excluded.item;
 -- Copies made before 047 have no pressure. Preserve the live value in that case.
 update public.session_signal
    set pressure=coalesce((data->>'pressure')::smallint,pressure),
        pressure_revision=pressure_revision+1, seq=seq+1
  where singleton;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
 update mesa_private.game_copies set imported_at=now() where id=ref;
 return stats;
end $function$;
revoke all on function mesa_private.game_data() from public,anon,authenticated;
revoke all on function public.session_sync(boolean), public.session_action(text,uuid,jsonb),
 public.restore_game(jsonb,uuid) from public,anon;
grant execute on function public.session_sync(boolean), public.session_action(text,uuid,jsonb),
 public.restore_game(jsonb,uuid) to authenticated;

-- 048_director_adrenaline.sql
-- Private per campaign. Only the change signal is broadcast.
create table if not exists mesa_private.director_resources (
 singleton boolean primary key default true check(singleton),
 adrenaline smallint not null default 0 check(adrenaline between 0 and 12),
 adrenaline_revision bigint not null default 0
);
alter table mesa_private.director_resources enable row level security;
revoke all on mesa_private.director_resources from public,anon,authenticated;
insert into mesa_private.director_resources(singleton) values(true) on conflict do nothing;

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
  -- Only the Director can reach this branch. One step, one signal, no sheet edits.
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
     and abs(adrenaline-(p_data->>'value')::smallint)=1;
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

CREATE OR REPLACE FUNCTION public.session_sync(p_archive boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m mesa_private.memberships; recent jsonb:='[]';
begin
 select * into m from mesa_private.memberships where user_id=auth.uid() and active;
 if not found then raise insufficient_privilege;end if;
 if m.role='director' then
   select coalesce(jsonb_agg(s.character_id),'[]') into recent
   from mesa_private.seen s join mesa_private.memberships a on a.user_id=s.account and a.character_id=s.character_id
   where a.active and s.at > now()-interval '90 seconds';
 else
   insert into mesa_private.seen as s values(m.user_id,m.character_id,now())
   on conflict(account) do update set character_id=excluded.character_id,at=excluded.at
   where s.at < now()-interval '20 seconds' or s.character_id<>excluded.character_id;
 end if;
 return public.session_view(p_archive)||jsonb_build_object('recent',recent) ||
   (select jsonb_build_object('pressure',pressure,'pressure_revision',pressure_revision)
      from public.session_signal where singleton) ||
   case when m.role='director' then
     (select jsonb_build_object('adrenaline',adrenaline,'adrenaline_revision',adrenaline_revision)
        from mesa_private.director_resources where singleton)
   else '{}'::jsonb end;
end $function$;

CREATE OR REPLACE FUNCTION mesa_private.game_data()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select jsonb_build_object(
 'adrenaline',(select adrenaline from mesa_private.director_resources where singleton),
 'pressure',(select pressure from public.session_signal where singleton),
 'episodes',coalesce((select jsonb_agg(e order by id) from mesa_private.episodes e),'[]'),
 'tests',coalesce((select jsonb_agg(e order by id) from mesa_private.tests e),'[]'),
 'entries',coalesce((select jsonb_agg(e order by test_id,character_id) from mesa_private.entries e),'[]'),
 'templates',coalesce((select jsonb_agg(e order by id) from mesa_private.templates e),'[]'),
 'invasion',coalesce((select jsonb_agg(e order by id) from mesa_private.invasion e),'[]'),
 'characters',coalesce((select jsonb_agg(c order by c.id) from public.characters c),'[]'),
 'fields',coalesce((select jsonb_agg(f order by f.character_id,f.field) from public.sheet_fields f),'[]'),
 'drafts',coalesce((select jsonb_agg(d order by d.id) from mesa_private.scene_drafts d),'[]'),
 'active',(select to_jsonb(a) from mesa_private.active_scene a),
 'states',coalesce((select jsonb_agg(s order by s.module_id,s.field) from mesa_private.scene_states s),'[]'),
 'network',coalesce((select jsonb_agg(n order by n.module_id,n.node_id) from mesa_private.network_state n),'[]'),
 'notes',coalesce((select jsonb_agg(n order by n.id) from mesa_private.director_notes n),'[]'),
 'rolls',coalesce((select jsonb_agg(e order by e.seq) from public.roll_events e),'[]'))
$function$;

CREATE OR REPLACE FUNCTION public.restore_game(p_copy jsonb, p_before uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare data jsonb; ref uuid; stats jsonb; backup mesa_private.game_copies;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for update;
 if not found then raise insufficient_privilege;end if;
 if p_copy->>'format' is distinct from 'mnemosyne-game' or p_copy->>'version' is distinct from '2' or jsonb_typeof(p_copy->'data') is distinct from 'string' then raise invalid_parameter_value;end if;
 ref:=(p_copy->>'id')::uuid;
 select * into backup from mesa_private.game_copies where id=ref for update;
 if not found or backup.fingerprint is distinct from sha256(convert_to(p_copy->>'data','UTF8')) then raise exception 'Arquivo alterado ou de outra campanha.' using errcode='22023';end if;
 if backup.imported_at is not null then raise exception 'Esta cópia já foi restaurada.' using errcode='40001';end if;
 data:=(p_copy->>'data')::jsonb;
 select jsonb_object_agg(key,jsonb_array_length(value)) into stats from jsonb_each(data) where jsonb_typeof(value)='array';
 if p_before is null then return stats; end if;
 lock table public.characters,public.sheet_fields,public.roll_events,mesa_private.scene_drafts,mesa_private.active_scene,mesa_private.scene_states,mesa_private.network_state,public.scene_signal,mesa_private.director_resources,public.session_signal,mesa_private.episodes,mesa_private.tests,mesa_private.entries,mesa_private.templates,mesa_private.invasion in share row exclusive mode;
 if p_before=ref or not exists(select from mesa_private.game_copies where id=p_before and fingerprint=sha256(convert_to(mesa_private.game_data()::text,'UTF8'))) then
 raise exception 'A mesa mudou. Exporte uma nova cópia preventiva.' using errcode='40001';end if;
 -- Restore by immutable IDs. No account changes, no history truncation or deletion of newer characters.
 insert into public.characters as t select * from jsonb_populate_recordset(null::public.characters,data->'characters')
 on conflict(id) do update set name=excluded.name,version=t.version+1,updated_at=now();
 insert into public.sheet_fields as t select * from jsonb_populate_recordset(null::public.sheet_fields,data->'fields')
 on conflict(character_id,field) do update set value=excluded.value,version=t.version+1;
 insert into mesa_private.scene_drafts as t select * from jsonb_populate_recordset(null::mesa_private.scene_drafts,data->'drafts')
 on conflict(id) do update set name=excluded.name,notes=excluded.notes,modules=excluded.modules,version=t.version+1,saved_at=now();
 insert into mesa_private.director_notes select * from jsonb_populate_recordset(null::mesa_private.director_notes,data->'notes')
 on conflict(id) do update set body=excluded.body;
 insert into public.roll_events overriding system value select * from jsonb_populate_recordset(null::public.roll_events,data->'rolls')
 on conflict(id) do nothing;
 delete from mesa_private.active_scene where singleton;
 delete from mesa_private.scene_states where module_id is not null;
 delete from mesa_private.network_state where module_id is not null;
 if data->'active'<>'null'::jsonb then
 insert into mesa_private.active_scene select * from jsonb_populate_record(null::mesa_private.active_scene,data->'active');
 insert into mesa_private.scene_states select * from jsonb_populate_recordset(null::mesa_private.scene_states,data->'states');
 insert into mesa_private.network_state select * from jsonb_populate_recordset(null::mesa_private.network_state,data->'network');
 end if;
 -- Closed sessions and official results are append-only. Do not reopen past tests.
 insert into mesa_private.episodes select * from jsonb_populate_recordset(null::mesa_private.episodes,data->'episodes') on conflict do nothing;
 insert into mesa_private.tests select * from jsonb_populate_recordset(null::mesa_private.tests,data->'tests') on conflict do nothing;
 insert into mesa_private.entries select * from jsonb_populate_recordset(null::mesa_private.entries,data->'entries') on conflict do nothing;
 insert into mesa_private.invasion select * from jsonb_populate_recordset(null::mesa_private.invasion,data->'invasion') on conflict do nothing;
 insert into mesa_private.templates as t select * from jsonb_populate_recordset(null::mesa_private.templates,data->'templates')
 on conflict(id) do update set version=t.version+1,name=excluded.name,folder=excluded.folder,tags=excluded.tags,favorite=excluded.favorite,archived=excluded.archived,item=excluded.item;
 -- Keep live levels when restoring copies predating either resource.
 update mesa_private.director_resources
    set adrenaline=coalesce((data->>'adrenaline')::smallint,adrenaline),
        adrenaline_revision=adrenaline_revision+1
  where singleton;
 update public.session_signal
    set pressure=coalesce((data->>'pressure')::smallint,pressure),
        pressure_revision=pressure_revision+1, seq=seq+1
  where singleton;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
 update mesa_private.game_copies set imported_at=now() where id=ref;
 return stats;
end $function$;
revoke all on function mesa_private.game_data() from public,anon,authenticated;
revoke all on function public.session_sync(boolean), public.session_action(text,uuid,jsonb),
 public.restore_game(jsonb,uuid) from public,anon;
grant execute on function public.session_sync(boolean), public.session_action(text,uuid,jsonb),
 public.restore_game(jsonb,uuid) to authenticated;

-- 049_adrenaline_segments.sql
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


-- 050_track_actions.sql
-- Reuse the existing one-based specialBreath array for every configurable track.
create or replace function mesa_private.track_limit(item jsonb)
returns integer language sql immutable set search_path='' as $$
 select case when item->>'kind'='chase' then (item->>'goal')::int
   when item ? 'capacity' then (item->>'capacity')::int
   when item ? 'type' then coalesce((item->>'health')::int,
     case when item->>'breath' ~ '^[1-9][0-9]?$' then (item->>'breath')::int end,0)
   else (item->>'max')::int end
$$;

CREATE OR REPLACE FUNCTION mesa_private.special_breath_positions(m jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select coalesce(jsonb_agg(n order by n), '[]'::jsonb)
 from (
   select distinct trunc(n) as n
   from (
     select case when jsonb_typeof(v)='number' then (v#>>'{}')::numeric end as n
     from jsonb_array_elements(case when jsonb_typeof(m->'specialBreath')='array' then m->'specialBreath' else '[]'::jsonb end) t(v)
   ) positions
   where n >= 1 and n <= mesa_private.track_limit(m) and n = trunc(n)
 ) valid
$function$;

create or replace function mesa_private.check_track(item jsonb, advantages boolean default false)
returns void language plpgsql immutable set search_path='' as $$
declare a jsonb;
begin
 if item ? 'specialBreath' then
   if jsonb_typeof(item->'specialBreath') <> 'array' then raise invalid_parameter_value; end if;
   if jsonb_array_length(item->'specialBreath') <> jsonb_array_length(mesa_private.special_breath_positions(item))
     then raise invalid_parameter_value; end if;
 end if;
 if not item ? 'abilities' then return; end if;
 if jsonb_typeof(item->'abilities') <> 'array' then raise invalid_parameter_value; end if;
 for a in select value from jsonb_array_elements(item->'abilities') loop
   if jsonb_typeof(a->'name') is distinct from 'string' or length(a->>'name')>160
      or jsonb_typeof(a->'effect') is distinct from 'string' or length(a->>'effect')>20000
      or (a ? 'color' and (jsonb_typeof(a->'color') <> 'string' or a->>'color' !~ '^#[a-fA-F0-9]{6}$'))
      or (not advantages and (jsonb_typeof(a->'cost') is distinct from 'number' or a->>'cost' !~ '^[0-3]$'
          or (a ? 'icon' and (jsonb_typeof(a->'icon') <> 'string' or a->>'icon' !~ '^(gi[0-9]{1,5})?$'))))
     then raise invalid_parameter_value; end if;
 end loop;
end $$;

-- Whitelist public fields, including for old templates with out-of-range costs.
create or replace function mesa_private.track_view(item jsonb, show_actions boolean, show_boxes boolean)
returns jsonb language sql immutable set search_path='' as $$
 select case when show_actions and jsonb_typeof(item->'abilities')='array' then
   jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end || case when jsonb_typeof(a->'icon')='string' and a->>'icon' ~ '^gi[0-9]{1,5}$' then jsonb_build_object('icon',a->>'icon') else '{}'::jsonb end || case when a ? 'cost' then jsonb_build_object('cost',case when jsonb_typeof(a->'cost')='number' then greatest(0,least(3,trunc((a->>'cost')::numeric))) else 0 end) else '{}'::jsonb end order by ord)
     from jsonb_array_elements(item->'abilities') with ordinality t(a,ord)),'[]'::jsonb))
   else '{}'::jsonb end ||
   case when show_boxes and item ? 'specialBreath'
     then jsonb_build_object('specialBreath',mesa_private.special_breath_positions(item))
     else '{}'::jsonb end
$$;
revoke all on function mesa_private.track_limit(jsonb), mesa_private.check_track(jsonb,boolean),
 mesa_private.track_view(jsonb,boolean,boolean) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION mesa_private.check_network(m jsonb)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare n jsonb; e jsonb; ids uuid[]; k text; links text[]:='{}'; pair text; edge_ids uuid[]:='{}';
begin
 if jsonb_typeof(m->'nodes') is distinct from 'array' or jsonb_typeof(m->'edges') is distinct from 'array'
 or jsonb_typeof(m->'runners') is distinct from 'array' then raise invalid_parameter_value;end if;
 select array_agg((x->>'id')::uuid) into ids from jsonb_array_elements(m->'nodes') x;
 if cardinality(ids)<>(select count(distinct u) from unnest(ids) u) then raise invalid_parameter_value;end if;
 for n in select value from jsonb_array_elements(m->'nodes') loop
  if (n->>'id')::uuid::text is distinct from n->>'id' or (n->>'id') is null
    or jsonb_typeof(n->'visible') is distinct from 'boolean'
    or jsonb_typeof(n->'x') is distinct from 'number' or jsonb_typeof(n->'y') is distinct from 'number'
    or abs((n->>'x')::numeric)>10000000 or abs((n->>'y')::numeric)>10000000
    or not coalesce(n->>'type' in ('entry','firewall','ice','device','file','node'),false)
    or not coalesce(n->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(n->'name') is distinct from 'string' or length(trim(n->>'name')) not between 1 and 160
    then raise invalid_parameter_value;end if;
  if n ? 'icon' and (jsonb_typeof(n->'icon')<>'string' or n->>'icon' !~ '^(gi[0-9]{1,5})?$') then raise invalid_parameter_value;end if;
  if n ? 'annotations' and (jsonb_typeof(n->'annotations')<>'string' or length(n->>'annotations')>8100) then raise invalid_parameter_value;end if;
  foreach k in array array['width','height','health'] loop
   if n ? k and (jsonb_typeof(n->k)<>'number' or (n->>k)!~'^[0-9]{1,4}$' or (n->>k)::int not between
     (case k when 'width' then 180 when 'height' then 120 else 1 end) and (case when k='health' then 99 else 1200 end))
   then raise invalid_parameter_value;end if;
  end loop;
  perform mesa_private.check_track(n,n->>'type'='ice');
  if n ? 'controls' then
    if jsonb_typeof(n->'controls')<>'array' or jsonb_array_length(n->'controls')>40 then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(n->'controls') c where
     jsonb_typeof(c->'id') is distinct from 'string' or (c->>'id')::uuid::text<>c->>'id'
     or jsonb_typeof(c->'label') is distinct from 'string' or length(c->>'label')>80
     or jsonb_typeof(c->'max') is distinct from 'number' or (c->>'max')!~'^[1-9][0-9]?$'
     or c-array['id','label','max','specialBreath','abilities']<>'{}'::jsonb)
    or (select count(distinct c->>'id') from jsonb_array_elements(n->'controls') c)<>jsonb_array_length(n->'controls')
    then raise invalid_parameter_value;end if;
    perform mesa_private.check_track(c) from jsonb_array_elements(n->'controls') c;
  end if;
  foreach k in array array['description','defense','effect','status','attack','breath'] loop
   if n ? k and (jsonb_typeof(n->k)<>'string' or length(n->>k)>4000) then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 for e in select value from jsonb_array_elements(m->'edges') loop
  pair:=least(e->>'source',e->>'target')||greatest(e->>'source',e->>'target');
  if not coalesce((e->>'source')::uuid=any(ids) and (e->>'target')::uuid=any(ids),false)
    or e->>'source'=e->>'target' or (e->>'source')::uuid::text<>e->>'source' or (e->>'target')::uuid::text<>e->>'target'
    or (e->>'id') is null or (e->>'id')::uuid=any(edge_ids) or pair=any(links)
    or not coalesce(e->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(e->'label') is distinct from 'string' or length(e->>'label')>160 then raise invalid_parameter_value; end if;
  edge_ids:=array_append(edge_ids,(e->>'id')::uuid);links:=array_append(links,pair);
 end loop;
end $function$;

CREATE OR REPLACE FUNCTION mesa_private.validate_scene_modules(p_modules jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare m jsonb; k text; ids uuid[]:='{}'; mid uuid;
begin
 if jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value; end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  if m ? 'color' and (jsonb_typeof(m->'color') is distinct from 'string'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false)) then raise invalid_parameter_value;end if;
  if m->>'kind'='counter' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]?$'
    or not coalesce(m->>'color' ~ '^#[a-fA-F0-9]{6}$',false) or jsonb_typeof(m->'down') is distinct from 'boolean') then raise invalid_parameter_value;end if;
  if m ? 'countLabel' and (m->>'kind'<>'counter' or jsonb_typeof(m->'countLabel') is distinct from 'string' or length(m->>'countLabel')>160) then raise invalid_parameter_value; end if;
  if m->>'kind'='image' and not coalesce(mesa_private.check_sheet('portrait',m->'image') and length(m->>'image')>10,false) then raise invalid_parameter_value;end if;
  if m->>'kind' in ('npc','enemy') and m ? 'image' and not coalesce(mesa_private.check_sheet('portrait',m->'image'),false) then raise invalid_parameter_value;end if;
  if m->>'kind'='npc' then
    if m->'capacity' is distinct from '3'::jsonb or jsonb_typeof(m->'traits') is distinct from 'object'
    or (m->'traits')-array['stat0','stat1','stat2','stat3','stat4'] <> '{}'::jsonb
    or exists(select from generate_series(0,4) i where not coalesce(mesa_private.check_sheet('_stat'||i,m->'traits'->('stat'||i)),false))
    then raise invalid_parameter_value;end if;
  end if;
  if m->>'kind'='companion' and (m->>'owner' is null or jsonb_typeof(m->'ref') is distinct from 'string'
     or not (m->>'ref' ~ '^companion:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) then raise invalid_parameter_value;end if;
  if m->>'owner' is not null and (m->>'kind' not in ('companion','chase') or (m->>'owner')::uuid::text<>m->>'owner') then raise invalid_parameter_value;end if;

  if m->>'kind'='net' then perform mesa_private.check_network(m); end if;
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m ? 'icon' and (jsonb_typeof(m->'icon')<>'string' or length(m->>'icon')>24) then raise invalid_parameter_value;end if;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  if m ?| array['abilities','specialBreath'] then
    if m->>'kind' not in ('enemy','counter','chase') then raise invalid_parameter_value; end if;
    perform mesa_private.check_track(m,m->>'kind'='enemy');
  end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
end $function$;

CREATE OR REPLACE FUNCTION mesa_private.network_view(m jsonb, admin boolean, actor uuid, keep_live boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with nodes as materialized (
  select n,ord,n->>'id' id,(n->>'visible')::boolean visible,
   case when n->>'type'='entry' then true else coalesce(s.hacked,false) end opened,
   s.access_mode,s.marks,coalesce(s.status,n->>'status','') status,coalesce(s.version,1) version
  from jsonb_array_elements(m->'nodes') with ordinality t(n,ord)
  left join mesa_private.network_state s on keep_live and s.module_id=(m->>'id')::uuid and s.node_id=(n->>'id')::uuid
  where admin or (n->>'visible')::boolean
 ), links as materialized (
  select e,t.ord,a.id a,b.id b,a.opened and a.visible a_open,b.opened and b.visible b_open
  from jsonb_array_elements(m->'edges') with ordinality t(e,ord)
  join nodes a on a.id=e->>'source' join nodes b on b.id=e->>'target'
 ), reachable as (
  select a id from links where b_open union select b from links where a_open
 )
 select jsonb_build_object('control',admin or coalesce((m->'runners') ? actor::text,false),
 'nodes',coalesce((select jsonb_agg(jsonb_build_object(
 'id',id,'icon',n->'icon','name',n->'name','type',n->'type','visible',visible,'color',n->'color','x',n->'x','y',n->'y',
 'defense',n->'defense','description',n->'description','effect',n->'effect',
 'attack',case when n->>'type'='ice' then n->'attack' end,
 'breath',case when n->>'type'='ice' then n->'breath' end,
 'annotations',n->'annotations','width',n->'width','height',n->'height','health',n->'health',
 'controls',(select jsonb_agg(jsonb_build_object('id',c->'id','max',c->'max','label',c->'label') ||
     mesa_private.track_view(c,admin or mesa_private.scene_shows(m,'ability'),true) order by i)
     from jsonb_array_elements(n->'controls') with ordinality t(c,i)),'override',access_mode,
 'marks', (select jsonb_object_agg(k,v) from jsonb_each(marks) m(k,v) where
    (n->>'type'='ice' and k in ('health','alert')) or exists(select from jsonb_array_elements(n->'controls') c where c->>'id'=k)),
 'status',status,'version',version,'access',case when n->>'type'='entry' then 'entry' when opened then 'hacked'
 when access_mode is not null then access_mode when id in (select id from reachable) then 'available' else 'locked' end) ||
   case when n->>'type'='ice' then mesa_private.track_view(n,admin or mesa_private.scene_shows(m,'ability'),true)
   else '{}'::jsonb end order by ord) from nodes),'[]'),
 'edges',coalesce((select jsonb_agg(jsonb_build_object('id',e->'id','source',a,'target',b,'color',e->'color','label',e->'label') order by ord) from links),'[]'))
$function$;

CREATE OR REPLACE FUNCTION mesa_private.scene_view(p_name text, p_modules jsonb, p_director boolean, p_character uuid, p_keep boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective','icon']
    when 'hack' then array['description','defense','icon']
    else array['description','defense','attack','ability','icon'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  if m->>'kind' in ('enemy','chase','counter') then
    cfg:=cfg||mesa_private.track_view(m,p_director or mesa_private.scene_shows(m,'ability'),
      p_director or mesa_private.scene_shows(m,case m->>'kind' when 'enemy' then 'breath' when 'chase' then 'progress' else 'count' end));
  end if;
  if jsonb_typeof(m->'color')='string' and m->>'color' ~ '^#[a-fA-F0-9]{6}$' then
    cfg:=cfg||jsonb_build_object('color',m->>'color');
  end if;
  if m->>'kind'='counter' then
    cfg:=cfg||jsonb_build_object('down',m->'down');
    if (p_director or mesa_private.scene_shows(m,'count')) and m ? 'countLabel' then cfg:=cfg||jsonb_build_object('countLabel',m->'countLabel'); end if;
  end if;
  if m->>'kind'='image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind' in ('npc','enemy') and (p_director or mesa_private.scene_shows(m,'image')) and m ? 'image' then cfg:=cfg||jsonb_build_object('image',m->>'image');end if;
  if m->>'kind'='npc' then cfg:=cfg||jsonb_build_object('traits',m->'traits');end if;
  if m->>'kind'='companion' then cfg:=cfg||jsonb_build_object('owner',m->>'owner','ref',m->>'ref');end if;
  if m->>'kind'='chase' and (p_director or mesa_private.scene_shows(m,'speed')) then cfg:=cfg||jsonb_build_object('owner',m->>'owner');end if;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  if m->>'kind'='net' then cfg:=cfg||mesa_private.network_view(m,p_director,p_character,p_keep); end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   if k='speed' and m->>'owner' is not null then
     state:=state||jsonb_build_object(
       'value',coalesce((select value from public.sheet_fields where character_id=(m->>'owner')::uuid and field in ('vehicleSpeed','speed')
          and jsonb_typeof(value)='number' order by field='vehicleSpeed' desc limit 1),'0'::jsonb),
       'version',coalesce((select version from public.sheet_fields where character_id=(m->>'owner')::uuid and field='vehicleSpeed'),0));
   end if;
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
end $function$;

CREATE OR REPLACE FUNCTION public.edit_live_module(p_revision integer, p_module uuid, p_config jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare live mesa_private.active_scene; d mesa_private.scene_drafts; item jsonb; pos int; dp int; k text; v jsonb; next_draft jsonb; delta jsonb; removed text[];
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege; end if;
 perform from public.scene_signal where singleton and revision=p_revision for update;
 if not found then raise exception 'A cena mudou. Reabra o módulo.' using errcode='40001'; end if;
 select * into strict live from mesa_private.active_scene where singleton for update;
 select ord-1,m into strict pos,item from jsonb_array_elements(live.modules) with ordinality t(m,ord) where m->>'id'=p_module::text;
 if jsonb_typeof(p_config) is distinct from 'object' or p_config->'id' is distinct from item->'id' or p_config->'kind' is distinct from item->'kind' then raise invalid_parameter_value; end if;
 -- Linked identities remain immutable during configuration edits.
 foreach k in array array['owner','ref'] loop
 if p_config->k is distinct from item->k then raise exception 'Alteração estrutural indisponível durante a cena.' using errcode='22023'; end if;
 end loop;
 for k,v in select field,value from mesa_private.scene_states where module_id=p_module loop
 perform mesa_private.check_scene_value(p_config,k,v);
 end loop;
 select * into strict d from mesa_private.scene_drafts where id=live.source for update;
 select ord-1 into dp from jsonb_array_elements(d.modules) with ordinality t(m,ord) where m->>'id'=p_module::text and m->>'kind'=item->>'kind';
 select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into delta from jsonb_each(p_config) where item->key is distinct from value;
 select coalesce(array_agg(key),'{}'::text[]) into removed from jsonb_object_keys(item) key where not p_config ? key;
 next_draft:=d.modules;
 if dp is not null then next_draft:=jsonb_set(next_draft,array[dp::text],((next_draft->dp)-removed)||delta); end if;
 perform mesa_private.validate_scene_modules(jsonb_set(live.modules,array[pos::text],p_config));
 if dp is not null then perform public.save_scene(d.id,d.version,d.name,d.notes,next_draft); end if;
 if item->>'kind'='net' then
   -- A concurrent mark may have arrived since the editor opened.
   if exists (
     select from jsonb_array_elements(p_config->'nodes') n join mesa_private.network_state s
       on s.module_id=p_module and s.node_id=(n->>'id')::uuid
     where (n->>'type'='ice' and (s.marks->>'health')::int > mesa_private.track_limit(n))
        or exists (select from jsonb_array_elements(n->'controls') c
          where (s.marks->>(c->>'id'))::int > (c->>'max')::int)
   ) then raise exception 'A barra não pode ficar abaixo do valor atual.' using errcode='22023'; end if;
   delete from mesa_private.network_state s where s.module_id=p_module
     and not exists(select from jsonb_array_elements(p_config->'nodes') n where (n->>'id')::uuid=s.node_id);
   insert into mesa_private.network_state(module_id,node_id,status)
     select p_module,(n->>'id')::uuid,coalesce(n->>'status','')
     from jsonb_array_elements(p_config->'nodes') n
     where not exists(select from mesa_private.network_state s where s.module_id=p_module and s.node_id=(n->>'id')::uuid);
 end if;
 update mesa_private.active_scene set modules=jsonb_set(modules,array[pos::text],p_config) where singleton;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $function$;

-- Preserve optional NET track colors in validated configuration and player projections.
-- Advantages may omit cost, but any special action must cost 0–3.
create or replace function mesa_private.check_track(item jsonb, advantages boolean default false)
returns void language plpgsql immutable set search_path='' as $$
declare a jsonb;
begin
 if item ? 'trackColor' and (jsonb_typeof(item->'trackColor') is distinct from 'string'
   or not coalesce(item->>'trackColor' ~ '^#[a-fA-F0-9]{6}$',false)) then raise invalid_parameter_value; end if;
 if item ? 'specialBreath' then
   if jsonb_typeof(item->'specialBreath') <> 'array' then raise invalid_parameter_value; end if;
   if jsonb_array_length(item->'specialBreath') <> jsonb_array_length(mesa_private.special_breath_positions(item))
     then raise invalid_parameter_value; end if;
 end if;
 if not item ? 'abilities' then return; end if;
 if jsonb_typeof(item->'abilities') <> 'array' then raise invalid_parameter_value; end if;
 for a in select value from jsonb_array_elements(item->'abilities') loop
   if jsonb_typeof(a->'name') is distinct from 'string' or length(a->>'name')>160
      or jsonb_typeof(a->'effect') is distinct from 'string' or length(a->>'effect')>20000
      or (a ? 'color' and (jsonb_typeof(a->'color') <> 'string' or a->>'color' !~ '^#[a-fA-F0-9]{6}$'))
      or ((not advantages or a ? 'cost') and (jsonb_typeof(a->'cost') is distinct from 'number' or a->>'cost' !~ '^[0-3]$'))
      or (a ? 'cost' and a ? 'icon' and (jsonb_typeof(a->'icon') <> 'string' or a->>'icon' !~ '^(gi[0-9]{1,5})?$'))
     then raise invalid_parameter_value; end if;
 end loop;
end $$;

create or replace function mesa_private.track_view(item jsonb, show_actions boolean, show_boxes boolean)
returns jsonb language sql immutable set search_path='' as $$
 select case when show_actions and jsonb_typeof(item->'abilities')='array' then
   jsonb_build_object('abilities',coalesce((select jsonb_agg(jsonb_build_object('name',a->>'name','effect',a->>'effect') || case when jsonb_typeof(a->'color')='string' and a->>'color' ~ '^#[a-fA-F0-9]{6}$' then jsonb_build_object('color',a->>'color') else '{}'::jsonb end || case when jsonb_typeof(a->'icon')='string' and a->>'icon' ~ '^gi[0-9]{1,5}$' then jsonb_build_object('icon',a->>'icon') else '{}'::jsonb end || case when a ? 'cost' then jsonb_build_object('cost',case when jsonb_typeof(a->'cost')='number' then greatest(0,least(3,trunc((a->>'cost')::numeric))) else 0 end) else '{}'::jsonb end order by ord)
     from jsonb_array_elements(item->'abilities') with ordinality t(a,ord)),'[]'::jsonb))
   else '{}'::jsonb end ||
   case when show_boxes and item ? 'specialBreath'
     then jsonb_build_object('specialBreath',mesa_private.special_breath_positions(item))
     else '{}'::jsonb end ||
   case when show_boxes and jsonb_typeof(item->'trackColor')='string' and item->>'trackColor' ~ '^#[a-fA-F0-9]{6}$'
     then jsonb_build_object('trackColor',item->>'trackColor') else '{}'::jsonb end
$$;
CREATE OR REPLACE FUNCTION mesa_private.check_network(m jsonb)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare n jsonb; e jsonb; ids uuid[]; k text; links text[]:='{}'; pair text; edge_ids uuid[]:='{}';
begin
 if jsonb_typeof(m->'nodes') is distinct from 'array' or jsonb_typeof(m->'edges') is distinct from 'array'
 or jsonb_typeof(m->'runners') is distinct from 'array' then raise invalid_parameter_value;end if;
 select array_agg((x->>'id')::uuid) into ids from jsonb_array_elements(m->'nodes') x;
 if cardinality(ids)<>(select count(distinct u) from unnest(ids) u) then raise invalid_parameter_value;end if;
 for n in select value from jsonb_array_elements(m->'nodes') loop
  if (n->>'id')::uuid::text is distinct from n->>'id' or (n->>'id') is null
    or jsonb_typeof(n->'visible') is distinct from 'boolean'
    or jsonb_typeof(n->'x') is distinct from 'number' or jsonb_typeof(n->'y') is distinct from 'number'
    or abs((n->>'x')::numeric)>10000000 or abs((n->>'y')::numeric)>10000000
    or not coalesce(n->>'type' in ('entry','firewall','ice','device','file','node'),false)
    or not coalesce(n->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(n->'name') is distinct from 'string' or length(trim(n->>'name')) not between 1 and 160
    then raise invalid_parameter_value;end if;
  if n ? 'icon' and (jsonb_typeof(n->'icon')<>'string' or n->>'icon' !~ '^(gi[0-9]{1,5})?$') then raise invalid_parameter_value;end if;
  if n ? 'annotations' and (jsonb_typeof(n->'annotations')<>'string' or length(n->>'annotations')>8100) then raise invalid_parameter_value;end if;
  foreach k in array array['width','height','health'] loop
   if n ? k and (jsonb_typeof(n->k)<>'number' or (n->>k)!~'^[0-9]{1,4}$' or (n->>k)::int not between
     (case k when 'width' then 180 when 'height' then 120 else 1 end) and (case when k='health' then 99 else 1200 end))
   then raise invalid_parameter_value;end if;
  end loop;
  perform mesa_private.check_track(n,n->>'type'='ice');
  if n ? 'controls' then
    if jsonb_typeof(n->'controls')<>'array' or jsonb_array_length(n->'controls')>40 then raise invalid_parameter_value;end if;
    if exists(select from jsonb_array_elements(n->'controls') c where
     jsonb_typeof(c->'id') is distinct from 'string' or (c->>'id')::uuid::text<>c->>'id'
     or jsonb_typeof(c->'label') is distinct from 'string' or length(c->>'label')>80
     or jsonb_typeof(c->'max') is distinct from 'number' or (c->>'max')!~'^[1-9][0-9]?$'
     or c-array['id','label','max','specialBreath','abilities','trackColor']<>'{}'::jsonb)
    or (select count(distinct c->>'id') from jsonb_array_elements(n->'controls') c)<>jsonb_array_length(n->'controls')
    then raise invalid_parameter_value;end if;
    perform mesa_private.check_track(c) from jsonb_array_elements(n->'controls') c;
  end if;
  foreach k in array array['description','defense','effect','status','attack','breath'] loop
   if n ? k and (jsonb_typeof(n->k)<>'string' or length(n->>k)>4000) then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 for e in select value from jsonb_array_elements(m->'edges') loop
  pair:=least(e->>'source',e->>'target')||greatest(e->>'source',e->>'target');
  if not coalesce((e->>'source')::uuid=any(ids) and (e->>'target')::uuid=any(ids),false)
    or e->>'source'=e->>'target' or (e->>'source')::uuid::text<>e->>'source' or (e->>'target')::uuid::text<>e->>'target'
    or (e->>'id') is null or (e->>'id')::uuid=any(edge_ids) or pair=any(links)
    or not coalesce(e->>'color' ~ '^#[0-9a-fA-F]{6}$',false)
    or jsonb_typeof(e->'label') is distinct from 'string' or length(e->>'label')>160 then raise invalid_parameter_value; end if;
  edge_ids:=array_append(edge_ids,(e->>'id')::uuid);links:=array_append(links,pair);
 end loop;
end $function$;
