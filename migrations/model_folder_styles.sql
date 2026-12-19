alter table mesa_private.model_terms add column if not exists icon text, add column if not exists color text;
create or replace function public.model_catalog() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege; end if;
return (select jsonb_build_object('folders',coalesce(jsonb_agg(name order by lower(name)) filter(where kind='folder'),'[]'),'tags',coalesce(jsonb_agg(name order by lower(name)) filter(where kind='tag'),'[]'),'folderStyles',coalesce(jsonb_object_agg(lower(name),jsonb_strip_nulls(jsonb_build_object('icon',icon,'color',color))) filter(where kind='folder'),'{}')) from mesa_private.model_terms);
end $$;
create or replace function public.set_model_folder_style(p_name text,p_field text,p_value text) returns jsonb language plpgsql security definer set search_path='' as $$
begin
if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege; end if;
if p_field is null or p_field not in ('icon','color') or (p_value is not null and ((p_field='icon' and p_value !~ '^gi[0-9]{1,5}$') or (p_field='color' and p_value !~ '^#[0-9a-fA-F]{6}$'))) then raise invalid_parameter_value; end if;
update mesa_private.model_terms set icon=case when p_field='icon' then p_value else icon end,color=case when p_field='color' then p_value else color end where kind='folder' and lower(name)=lower(trim(p_name));
if not found then raise invalid_parameter_value; end if;
return public.model_catalog();
end $$;
revoke all on function public.set_model_folder_style(text,text,text) from public,anon;
grant execute on function public.set_model_folder_style(text,text,text) to authenticated;
