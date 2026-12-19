-- Presence is ephemeral. Exclude it from backups and expose only recent character
-- IDs to the Director. A suspended browser is not evidence of disconnection.
create table if not exists mesa_private.seen (
  account uuid primary key references auth.users(id) on delete cascade,
  character_id uuid not null references public.characters(id) on delete cascade,
  at timestamptz not null
);
revoke all on mesa_private.seen from public,anon,authenticated;

create or replace function public.session_sync(p_archive boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m mesa_private.memberships; recent jsonb:='[]';
begin
 select * into m from mesa_private.memberships where user_id=auth.uid() and active;
 if not found then raise insufficient_privilege;end if;
 if m.role='director' then
   select coalesce(jsonb_agg(s.character_id),'[]') into recent
   from mesa_private.seen s join mesa_private.memberships a on a.user_id=s.account and a.character_id=s.character_id
   where a.active and s.at > now()-interval '90 seconds';
 else
   insert into mesa_private.seen as s values(m.user_id,m.character_id,now())
   on conflict(account) do update set character_id=excluded.character_id,at=excluded.at
   where s.at < now()-interval '20 seconds' or s.character_id<>excluded.character_id;
 end if;
 return public.session_view(p_archive)||jsonb_build_object('recent',recent);
end $$;

-- Compare the Director's baseline under lock before saving or closing.
create or replace function public.episode_notes(p_id uuid,p_before text,p_notes text,p_close boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare e mesa_private.episodes;
begin
 perform from mesa_private.memberships where user_id=auth.uid() and active and role='director' for share;
 if not found then raise insufficient_privilege;end if;
 if p_notes is null or length(p_notes)>20000 then raise invalid_parameter_value;end if;
 select * into e from mesa_private.episodes where id=p_id and ended is null for update;
 if not found or (e.notes is distinct from p_before and e.notes is distinct from p_notes) then
   raise exception 'Episódio alterado. Confira as anotações salvas.' using errcode='40001';
 end if;
 update mesa_private.episodes set notes=p_notes,ended=case when p_close then now() end where id=p_id;
 update public.session_signal set seq=seq+1;
end $$;
revoke all on function public.session_sync(boolean),public.episode_notes(uuid,text,text,boolean) from public,anon;
grant execute on function public.session_sync(boolean),public.episode_notes(uuid,text,text,boolean) to authenticated;
