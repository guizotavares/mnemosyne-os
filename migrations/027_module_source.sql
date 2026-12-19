-- Take a template only from the published scene, never from a newer private draft.
create or replace function public.module_source(p_revision int, p_module uuid, p_current boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare item jsonb; snapshot jsonb; values_now jsonb;
begin
 if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege;end if;
 select m into item from mesa_private.active_scene a
 join public.scene_signal s on s.singleton and s.revision=p_revision
 cross join lateral jsonb_array_elements(a.modules) m
 where a.singleton and m->>'id'=p_module::text and m->>'kind'<>'companion';
 if not found then raise exception 'Confira a cena atual antes de copiar.' using errcode='40001';end if;
 if p_current then
   -- Includes the manual or linked vehicle speed without retaining its character.
   snapshot:=mesa_private.scene_view('',jsonb_build_array(item),true,null,true);
   select jsonb_object_agg(key,value->'value') into values_now
    from jsonb_each(snapshot#>'{modules,0,states}');
   item:=jsonb_set(item,'{initial}',coalesce(values_now,'{}'));
 end if;
 item:=(item-array['owner','ref','runners','allow'])||jsonb_build_object('allow','{}'::jsonb);
 if item->>'kind'='net' then item:=item||'{"runners":[]}'::jsonb;end if;
 return item;
end $$;
revoke all on function public.module_source(int,uuid,boolean) from public,anon;
grant execute on function public.module_source(int,uuid,boolean) to authenticated;
