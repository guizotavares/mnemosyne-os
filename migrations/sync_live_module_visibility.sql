create or replace function public.reveal_module(p_revision integer,p_module uuid,p_visible boolean)
returns void language plpgsql security definer set search_path='' as $$
declare live mesa_private.active_scene; draft mesa_private.scene_drafts; pos int; draft_pos int; item jsonb;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found or p_visible is null then raise insufficient_privilege; end if;
 perform from public.scene_signal where singleton and revision=p_revision for update;
 if not found then raise exception 'Cena alterada. Confira a visibilidade.' using errcode='40001'; end if;
 select * into strict live from mesa_private.active_scene where singleton for update;
 select ord-1,m into strict pos,item from jsonb_array_elements(live.modules) with ordinality t(m,ord) where m->>'id'=p_module::text;
 select * into strict draft from mesa_private.scene_drafts where id=live.source for update;
 select ord-1 into draft_pos from jsonb_array_elements(draft.modules) with ordinality t(m,ord)
 where m->>'id'=p_module::text and m->>'kind'=item->>'kind';
 if draft_pos is not null and draft.modules->draft_pos->'visible' is distinct from to_jsonb(p_visible) then
   update mesa_private.scene_drafts set modules=jsonb_set(modules,array[draft_pos::text,'visible'],to_jsonb(p_visible)),
     version=version+1,saved_at=clock_timestamp() where id=draft.id;
 end if;
 if item->'visible' is distinct from to_jsonb(p_visible) then
   update mesa_private.active_scene set modules=jsonb_set(modules,array[pos::text,'visible'],to_jsonb(p_visible)) where singleton;
 end if;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;