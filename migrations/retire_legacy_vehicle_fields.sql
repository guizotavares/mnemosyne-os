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
