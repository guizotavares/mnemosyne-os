-- A regular save must still reject a deleted row. Only an explicit undo can
-- restore it in place. Preserve the immutable key used by companion links.
create or replace function public.restore_card(p_id uuid,p_field text,p_value jsonb,p_version int)
returns public.sheet_fields language plpgsql security definer set search_path='' as $$
declare restored public.sheet_fields;
begin
 perform from public.characters where id=p_id and archived_at is null for share;
 if not found then raise insufficient_privilege;end if;
 perform from mesa_private.memberships where user_id=auth.uid() and active and (role='director' or character_id=p_id) for share;
 if not found then raise insufficient_privilege;end if;
 if p_field not like '%:%' or jsonb_typeof(p_value) is distinct from 'object'
    or not coalesce(mesa_private.check_sheet(p_field,p_value),false)
 then raise invalid_parameter_value;end if;
 update public.sheet_fields set value=p_value,version=version+1
 where character_id=p_id and field=p_field and version=p_version and value is null returning * into restored;
 if not found then raise exception 'Registro alterado em outra edição.' using errcode='40001';end if;
 return restored;
end $$;
revoke all on function public.restore_card(uuid,text,jsonb,int) from public,anon;
grant execute on function public.restore_card(uuid,text,jsonb,int) to authenticated;
