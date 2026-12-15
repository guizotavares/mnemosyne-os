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
