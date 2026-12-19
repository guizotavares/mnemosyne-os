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
