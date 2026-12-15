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
