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
