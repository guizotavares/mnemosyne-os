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
 update public.session_signal set seq=seq+1;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
 update mesa_private.game_copies set imported_at=now() where id=ref;
 return stats;
end $$;
revoke all on function mesa_private.game_data(),public.export_game(),public.restore_game(jsonb,uuid) from public,anon,authenticated;
grant execute on function public.export_game(),public.restore_game(jsonb,uuid) to authenticated;
