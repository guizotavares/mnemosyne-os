-- Read the exact live configuration without stripping permissions or links.
create or replace function public.live_module_config(p_revision integer,p_module uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare item jsonb;
begin
 if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege; end if;
 select m into strict item from mesa_private.active_scene a
 join public.scene_signal s on s.singleton and s.revision=p_revision
 cross join lateral jsonb_array_elements(a.modules) m
 where a.singleton and m->>'id'=p_module::text;
 return item;
end $$;
revoke all on function public.live_module_config(integer,uuid) from public,anon;
grant execute on function public.live_module_config(integer,uuid) to authenticated;
