-- Test project only. Simulate two tabs using the same revision.
begin;
do $test$
declare d uuid; p uuid; snap jsonb; saved jsonb; preventive jsonb; n int;
begin
 select user_id into strict d from mesa_private.memberships where active and role='director' limit 1;
 select user_id into strict p from mesa_private.memberships where active and role='player' limit 1;
 if has_table_privilege('authenticated','mesa_private.director_resources','SELECT,UPDATE') then
   raise exception 'Direct access allowed';
 end if;
 update mesa_private.director_resources set adrenaline=0, adrenaline_revision=0;
 perform set_config('request.jwt.claim.sub',d::text,true);
 perform set_config('role','authenticated',true);
 snap:=public.session_sync(false);
 for n in 1..12 loop
   perform public.session_action('adrenaline',gen_random_uuid(),jsonb_build_object('value',n,'revision',n-1));
 end loop;
 if (public.session_sync(false)->>'adrenaline')::int is distinct from 12
    or public.session_sync(false)->'pressure' is distinct from snap->'pressure' then raise exception 'Bad levels'; end if;
 begin
   perform public.session_action('adrenaline',gen_random_uuid(),'{"value":11,"revision":10}');
   raise exception 'Stale change accepted';
 exception when serialization_failure then null; end;
 begin
   perform public.session_action('adrenaline',gen_random_uuid(),'{"value":13,"revision":12}');
   raise exception 'Overflow accepted';
 exception when invalid_parameter_value then null; end;
 saved:=public.export_game();
 perform public.session_action('adrenaline',gen_random_uuid(),'{"value":11,"revision":12}');
 if (public.session_sync(true)->>'adrenaline')::int is distinct from 11 then raise exception 'Decrement failed'; end if;
 perform set_config('request.jwt.claim.sub',p::text,true);
 if public.session_sync(false) ?| array['adrenaline','adrenaline_revision'] then raise exception 'Private value exposed'; end if;
 begin
   perform public.session_action('adrenaline',gen_random_uuid(),'{"value":10,"revision":13}');
   raise exception 'Player write accepted';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',d::text,true);
 preventive:=public.export_game();
 perform public.restore_game(saved,(preventive->>'id')::uuid);
 if (public.session_sync(true)->>'adrenaline')::int is distinct from 12 then raise exception 'Restore failed'; end if;
 for n in select unnest(array[0,8,3,12]) loop
   snap:=public.session_sync(false);
   perform public.session_action('adrenaline',gen_random_uuid(),
     jsonb_build_object('value',n,'revision',snap->'adrenaline_revision'));
   if (public.session_sync(false)->>'adrenaline')::int is distinct from n then raise exception 'Segment failed'; end if;
 end loop;
end $test$;
select 'adrenaline ok' as result;
rollback;
