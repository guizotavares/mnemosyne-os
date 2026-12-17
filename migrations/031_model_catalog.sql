-- One installation hosts one campaign. Keep names available after a model moves.
create table if not exists mesa_private.model_terms (
  kind text not null check (kind in ('folder', 'tag')),
  name text not null check (length(name) between 1 and 500),
  primary key (kind, name)
);
create unique index if not exists model_terms_folded on mesa_private.model_terms(kind, lower(name));
revoke all on mesa_private.model_terms from public, anon, authenticated;

create or replace function mesa_private.template_terms(folder text, tags text)
returns table(kind text, name text) language sql immutable set search_path='' as $$
  select 'folder', trim(folder) where trim(folder) <> ''
  union all
  select 'tag', trim(tag) from unnest(string_to_array(tags, ',')) tag where trim(tag) <> ''
$$;
create or replace function mesa_private.remember_template_terms()
returns trigger language plpgsql set search_path='' as $$
begin
  insert into mesa_private.model_terms
    select * from mesa_private.template_terms(new.folder, new.tags)
    order by kind, lower(name), name on conflict do nothing;
  return new;
end $$;
revoke all on function mesa_private.template_terms(text,text), mesa_private.remember_template_terms()
  from public, anon, authenticated;
drop trigger if exists remember_template_terms on mesa_private.templates;
create trigger remember_template_terms after insert or update of folder, tags on mesa_private.templates
  for each row execute function mesa_private.remember_template_terms();

insert into mesa_private.model_terms
  select terms.* from mesa_private.templates t
  cross join lateral mesa_private.template_terms(t.folder, t.tags) terms
  order by terms.kind, lower(terms.name), terms.name on conflict do nothing;

create or replace function public.model_catalog() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege; end if;
  return (select jsonb_build_object(
    'folders', coalesce(jsonb_agg(name order by lower(name)) filter (where kind='folder'), '[]'),
    'tags', coalesce(jsonb_agg(name order by lower(name)) filter (where kind='tag'), '[]')
  ) from mesa_private.model_terms);
end $$;
revoke all on function public.model_catalog() from public, anon;
grant execute on function public.model_catalog() to authenticated;
