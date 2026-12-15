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
