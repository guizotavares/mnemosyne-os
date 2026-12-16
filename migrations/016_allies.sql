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
