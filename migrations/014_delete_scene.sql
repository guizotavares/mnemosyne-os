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
