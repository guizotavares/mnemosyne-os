create or replace function public.edit_live_module(p_revision integer,p_module uuid,p_config jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare live mesa_private.active_scene; d mesa_private.scene_drafts; item jsonb; pos int; dp int; k text; v jsonb; next_draft jsonb; delta jsonb; removed text[];
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege; end if;
 perform from public.scene_signal where singleton and revision=p_revision for update;
 if not found then raise exception 'A cena mudou. Reabra o módulo.' using errcode='40001'; end if;
 select * into strict live from mesa_private.active_scene where singleton for update;
 select ord-1,m into strict pos,item from jsonb_array_elements(live.modules) with ordinality t(m,ord) where m->>'id'=p_module::text;
 if jsonb_typeof(p_config) is distinct from 'object' or p_config->'id' is distinct from item->'id' or p_config->'kind' is distinct from item->'kind' then raise invalid_parameter_value; end if;
 -- Linked identities remain immutable during configuration edits.
 foreach k in array array['owner','ref'] loop
 if p_config->k is distinct from item->k then raise exception 'Alteração estrutural indisponível durante a cena.' using errcode='22023'; end if;
 end loop;
 for k,v in select field,value from mesa_private.scene_states where module_id=p_module loop
 perform mesa_private.check_scene_value(p_config,k,v);
 end loop;
 select * into strict d from mesa_private.scene_drafts where id=live.source for update;
 select ord-1 into dp from jsonb_array_elements(d.modules) with ordinality t(m,ord) where m->>'id'=p_module::text and m->>'kind'=item->>'kind';
 select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into delta from jsonb_each(p_config) where item->key is distinct from value;
 select coalesce(array_agg(key),'{}'::text[]) into removed from jsonb_object_keys(item) key where not p_config ? key;
 next_draft:=d.modules;
 if dp is not null then next_draft:=jsonb_set(next_draft,array[dp::text],((next_draft->dp)-removed)||delta); end if;
 -- Reuse the canonical validator for the live configuration as well as the draft.
 -- A temporary draft update is rolled back by a nested exception block.
 begin
 perform public.save_scene(d.id,d.version,d.name,d.notes,jsonb_set(live.modules,array[pos::text],p_config));
 raise exception using errcode='ZX001',message='validation complete';
 exception when sqlstate 'ZX001' then null;
 end;
 if dp is not null then perform public.save_scene(d.id,d.version,d.name,d.notes,next_draft); end if;
 if item->>'kind'='net' then
   delete from mesa_private.network_state s where s.module_id=p_module
     and not exists(select from jsonb_array_elements(p_config->'nodes') n where (n->>'id')::uuid=s.node_id);
   insert into mesa_private.network_state(module_id,node_id,status)
     select p_module,(n->>'id')::uuid,coalesce(n->>'status','')
     from jsonb_array_elements(p_config->'nodes') n
     where not exists(select from mesa_private.network_state s where s.module_id=p_module and s.node_id=(n->>'id')::uuid);
 end if;
 update mesa_private.active_scene set modules=jsonb_set(modules,array[pos::text],p_config) where singleton;
 update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;
revoke all on function public.edit_live_module(integer,uuid,jsonb) from public,anon;
grant execute on function public.edit_live_module(integer,uuid,jsonb) to authenticated;
