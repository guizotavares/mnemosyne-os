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
