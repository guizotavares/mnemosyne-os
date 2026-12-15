-- Realtime broadcasts invalidation counters only. Drafts and grants never enter the feed.
create table if not exists mesa_private.scene_drafts(
 id uuid primary key, name text not null, notes text not null default '',
 modules jsonb not null, version int not null default 1, saved_at timestamptz not null default now()
);
create table if not exists mesa_private.active_scene(
 singleton boolean primary key default true check(singleton),
 source uuid references mesa_private.scene_drafts, name text not null, modules jsonb not null
);
create table if not exists mesa_private.scene_states(
 module_id uuid, field text, value jsonb not null, version int not null default 1,
 primary key(module_id,field)
);
revoke all on mesa_private.scene_drafts,mesa_private.active_scene,mesa_private.scene_states from public,anon,authenticated;
create table if not exists public.scene_signal(
 singleton boolean primary key default true check(singleton),
 revision int not null default 0, seq bigint not null default 0
);
insert into public.scene_signal(singleton) values(true) on conflict do nothing;
alter table public.scene_signal enable row level security;
revoke all on public.scene_signal from public,anon,authenticated;
grant select on public.scene_signal to authenticated;
drop policy if exists scene_reader on public.scene_signal;
create policy scene_reader on public.scene_signal for select to authenticated using ((select public.my_access()) is not null);
do $$ begin
 if not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='scene_signal') then
 alter publication supabase_realtime add table public.scene_signal;
 end if;
end $$;

create or replace function mesa_private.scene_fields(kind text) returns text[] language sql immutable set search_path='' as $$
 select case kind when 'chase' then array['progress','speed'] when 'enemy' then array['breath','status'] when 'hack' then array['status'] end
$$;
create or replace function mesa_private.scene_limit(m jsonb,k text) returns int language sql immutable set search_path='' as $$
 select case k when 'progress' then (m->>'goal')::int when 'speed' then 6 when 'breath' then (m->>'capacity')::int end
$$;
create or replace function mesa_private.check_scene_value(m jsonb,k text,v jsonb) returns void language plpgsql immutable set search_path='' as $$
begin
 if v is null or not coalesce(k=any(mesa_private.scene_fields(m->>'kind')),false) then raise invalid_parameter_value;end if;
 if k='status' then
  if jsonb_typeof(v)<>'string' or length(v#>>'{}')>4000 then raise invalid_parameter_value; end if;
 elsif jsonb_typeof(v)<>'number' or v::text!~'^[0-9]+$' or not coalesce(v::text::int<=mesa_private.scene_limit(m,k),false) then
  raise exception 'Valor fora da barra. Confira o limite e o valor ao vivo.' using errcode='22023';
 end if;
end $$;

create or replace function public.scene_library() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if public.my_access()->>'role' is distinct from 'director' then raise insufficient_privilege;end if;
 return coalesce((select jsonb_agg(to_jsonb(d) order by saved_at desc,id) from mesa_private.scene_drafts d),'[]');
end $$;
create or replace function public.save_scene(p_id uuid,p_version int,p_name text,p_notes text,p_modules jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m jsonb; k text; d mesa_private.scene_drafts; ids uuid[]:='{}'; mid uuid;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and role='director' and active for share;
 if not found then raise insufficient_privilege;end if;
 if p_id is null or p_name is null or length(trim(p_name)) not between 1 and 160 or p_notes is null or length(p_notes)>20000 or jsonb_typeof(p_modules) is distinct from 'array' then raise invalid_parameter_value;end if;
 for m in select value from jsonb_array_elements(p_modules) loop
  mid:=(m->>'id')::uuid;
  if mid is null or mid=any(ids) or mesa_private.scene_fields(m->>'kind') is null
    or jsonb_typeof(m->'visible') is distinct from 'boolean' or jsonb_typeof(m->'hidden') is distinct from 'array'
    or jsonb_typeof(m->'allow') is distinct from 'object' or jsonb_typeof(m->'initial') is distinct from 'object'
    or jsonb_typeof(m->'name') is distinct from 'string' or length(trim(m->>'name')) not between 1 and 160
    then raise invalid_parameter_value; end if;
  ids:=array_append(ids,mid);
  foreach k in array array['description','defense','ability','objective','subject','cost','attack','notes'] loop
    if m ? k and (jsonb_typeof(m->k)<>'string' or length(m->>k)>20000) then raise invalid_parameter_value;end if;
  end loop;
  if m->>'kind'='chase' and (jsonb_typeof(m->'goal') is distinct from 'number' or (m->>'goal')::int not between 6 and 18 or (m->>'goal')!~'^[0-9]+$') then raise invalid_parameter_value;end if;
  if m->>'kind'='enemy' and (jsonb_typeof(m->'capacity') is distinct from 'number' or (m->>'capacity')!~'^[1-9][0-9]*$' or (m->>'capacity')::int<1) then raise invalid_parameter_value;end if;
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
    perform mesa_private.check_scene_value(m,k,m->'initial'->k);
    if m->'allow' ? k and jsonb_typeof(m->'allow'->k)<>'array' then raise invalid_parameter_value;end if;
  end loop;
 end loop;
 if p_version=0 then
  insert into mesa_private.scene_drafts(id,name,modules,notes) values(p_id,trim(p_name),p_modules,p_notes)
   on conflict do nothing returning * into d;
 else
  update mesa_private.scene_drafts set name=trim(p_name),modules=p_modules,notes=p_notes,version=version+1,saved_at=clock_timestamp()
   where id=p_id and version=p_version returning * into d;
 end if;
 if not found then raise exception 'Rascunho alterado em outra janela. Reabra a cena ou salve uma cópia.' using errcode='40001';end if;
 return to_jsonb(d);
end $$;

-- Use the same whitelist for the player snapshot, previews and write checks.
create or replace function mesa_private.scene_shows(m jsonb,k text) returns boolean language sql immutable set search_path='' as $$
 select (m->'visible'='true'::jsonb) and not (m->'hidden' ? k)
$$;
create or replace function mesa_private.scene_view(p_name text,p_modules jsonb,p_director boolean,p_character uuid,p_keep boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare m jsonb; k text; cfg jsonb; state jsonb; states jsonb; items jsonb:='[]'; s mesa_private.scene_states;
begin
 for m in select value from jsonb_array_elements(p_modules) loop
  if not p_director and not mesa_private.scene_shows(m,'name') then continue; end if;
  cfg:=jsonb_build_object('id',m->'id','kind',m->'kind','name',m->'name');
  foreach k in array (case m->>'kind'
    when 'chase' then array['description','ability','objective']
    when 'hack' then array['description','subject','defense','cost']
    else array['description','defense','attack','ability'] end) loop
    if p_director or mesa_private.scene_shows(m,k) then cfg:=cfg||jsonb_build_object(k,m->k);end if;
  end loop;
  if p_director then cfg:=cfg||jsonb_build_object('visible',m->'visible','hidden',m->'hidden','notes',m->'notes');end if;
  states:='{}';
  foreach k in array mesa_private.scene_fields(m->>'kind') loop
   if not p_director and not mesa_private.scene_shows(m,k) then continue;end if;
   select * into s from mesa_private.scene_states where p_keep and module_id=(m->>'id')::uuid and field=k;
   state:=jsonb_build_object('value',coalesce(s.value,m->'initial'->k),'version',coalesce(s.version,1),
     'max',mesa_private.scene_limit(m,k),'edit',p_director or coalesce((m->'allow'->k) ? p_character::text,false));
   states:=states||jsonb_build_object(k,state);
  end loop;
  items:=items||jsonb_build_array(cfg||jsonb_build_object('states',states));
 end loop;
 return jsonb_build_object('name',p_name,'modules',items);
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
  return result||mesa_private.scene_view(draft.name,draft.modules,false,null,live.source=p_preview);
 end if;
 if live.source is null then return result;end if;
 if admin then result:=result||jsonb_build_object('source',live.source);end if;
 return result||mesa_private.scene_view(live.name,live.modules,admin,(a->>'character_id')::uuid,true);
end $$;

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
 for m in select value from jsonb_array_elements(d.modules) loop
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

create or replace function public.change_scene_state(p_revision int,p_module uuid,p_field text,p_value jsonb,p_version int)
returns void language plpgsql security definer set search_path='' as $$
declare actor mesa_private.memberships; m jsonb;
begin
 select * into actor from mesa_private.memberships where user_id=auth.uid() and active for share;
 if not found then raise insufficient_privilege;end if;
 perform from public.scene_signal where revision=p_revision for update;
 if not found then raise exception 'A cena mudou.' using errcode='40001';end if;
 select x into m from mesa_private.active_scene l cross join lateral jsonb_array_elements(l.modules) x where (x->>'id')::uuid=p_module;
 if m is null or not coalesce(p_field=any(mesa_private.scene_fields(m->>'kind')),false) then raise insufficient_privilege;end if;
 if actor.role<>'director' and not coalesce(mesa_private.scene_shows(m,'name') and mesa_private.scene_shows(m,p_field)
   and ((m->'allow'->p_field) ? actor.character_id::text),false) then raise insufficient_privilege;end if;
 perform mesa_private.check_scene_value(m,p_field,p_value);
 update mesa_private.scene_states set value=p_value,version=version+1 where module_id=p_module and field=p_field and version=p_version;
 if not found then raise exception 'Estado alterado. Confira o valor da mesa.' using errcode='40001';end if;
 update public.scene_signal set seq=seq+1 where singleton;
end $$;
revoke all on function mesa_private.scene_fields(text),mesa_private.scene_limit(jsonb,text),mesa_private.check_scene_value(jsonb,text,jsonb),mesa_private.scene_shows(jsonb,text),mesa_private.scene_view(text,jsonb,boolean,uuid,boolean) from public,anon,authenticated;
revoke all on function public.scene_library(),public.save_scene(uuid,int,text,text,jsonb),public.scene_snapshot(uuid),
 public.publish_scene(uuid,int,bigint),public.change_scene_state(int,uuid,text,jsonb,int) from public,anon,authenticated;
grant execute on function public.scene_library(),public.save_scene(uuid,int,text,text,jsonb),public.scene_snapshot(uuid),
 public.publish_scene(uuid,int,bigint),public.change_scene_state(int,uuid,text,jsonb,int) to authenticated;
