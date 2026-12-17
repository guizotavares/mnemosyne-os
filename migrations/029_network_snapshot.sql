-- Clone the published configuration and the confirmed live state in one transaction.
-- Keep progress out of drafts. New nodes start at version one, without copied history.
create or replace function public.copy_live_network(
  p_revision int, p_seq bigint, p_module uuid, p_copy uuid, p_name text, p_visible boolean
) returns void language plpgsql security definer set search_path='' as $$
declare
  source_module jsonb; target jsonb; ids jsonb; points jsonb; links jsonb;
  live mesa_private.active_scene; draft mesa_private.scene_drafts;
begin
  perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
  if not found then raise insufficient_privilege; end if;
  if p_copy is null or p_copy=p_module or p_name is null or length(trim(p_name)) not between 1 and 160
    or p_visible is null then raise invalid_parameter_value; end if;
  perform from public.scene_signal where singleton and revision=p_revision and seq=p_seq for update;
  if not found then raise exception 'A cena mudou. Confira a rede antes de copiar.' using errcode='40001'; end if;
  select * into strict live from mesa_private.active_scene where singleton for update;
  select * into strict draft from mesa_private.scene_drafts where id=live.source for update;
  source_module := public.module_source(p_revision,p_module,false);
  if source_module->>'kind' is distinct from 'net' or exists(
    select from jsonb_array_elements(live.modules || draft.modules) m where m->>'id'=p_copy::text
  ) then raise invalid_parameter_value; end if;

  select jsonb_object_agg(n->>'id',gen_random_uuid()) into ids
    from jsonb_array_elements(source_module->'nodes') n;
  select coalesce(jsonb_agg(
    (n-array['marks','version','access','override']) ||
    jsonb_build_object('id',ids->(n->>'id'),'controls',coalesce((
      select jsonb_agg(c||jsonb_build_object('id',gen_random_uuid()) order by i)
      from jsonb_array_elements(n->'controls') with ordinality t(c,i)
    ),'[]'::jsonb)) order by pos),'[]') into points
  from jsonb_array_elements(source_module->'nodes') with ordinality t(n,pos);
  select coalesce(jsonb_agg(e||jsonb_build_object('id',gen_random_uuid(),
    'source',ids->(e->>'source'),'target',ids->(e->>'target')) order by pos),'[]') into links
  from jsonb_array_elements(source_module->'edges') with ordinality t(e,pos);
  target := source_module || jsonb_build_object('id',p_copy,'name',trim(p_name),
    'visible',p_visible,'nodes',points,'edges',links);

  perform public.save_scene(draft.id,draft.version,draft.name,draft.notes,draft.modules||jsonb_build_array(target));
  insert into mesa_private.scene_states(module_id,field,value)
  select p_copy,'trace',coalesce((select value from mesa_private.scene_states
    where module_id=p_module and field='trace'),source_module#>'{initial,trace}');

  insert into mesa_private.network_state(module_id,node_id,hacked,status,access_mode,marks)
  select p_copy,(fresh->>'id')::uuid,coalesce(s.hacked,false),coalesce(s.status,n->>'status',''),
    s.access_mode,
    (case when n->>'type'='ice' then jsonb_strip_nulls(jsonb_build_object(
      'alert',s.marks->'alert','health',s.marks->'health')) else '{}'::jsonb end)
    || coalesce((select jsonb_object_agg(nc->>'id',s.marks->(oc->>'id'))
      from jsonb_array_elements(n->'controls') with ordinality o(oc,i)
      join jsonb_array_elements(fresh->'controls') with ordinality f(nc,i) using(i)
      where s.marks ? (oc->>'id')),'{}'::jsonb)
  from jsonb_array_elements(source_module->'nodes') with ordinality a(n,pos)
  join jsonb_array_elements(points) with ordinality b(fresh,pos) using(pos)
  left join mesa_private.network_state s on s.module_id=p_module and s.node_id=(n->>'id')::uuid;

  update mesa_private.active_scene set modules=modules||jsonb_build_array(target) where singleton;
  update public.scene_signal set revision=revision+1,seq=seq+1 where singleton;
end $$;
revoke all on function public.copy_live_network(int,bigint,uuid,uuid,text,boolean) from public,anon;
grant execute on function public.copy_live_network(int,bigint,uuid,uuid,text,boolean) to authenticated;
