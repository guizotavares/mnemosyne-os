-- Run on a test project with an active Director and player. Discard all changes.
begin;
do $test$
declare
 d uuid; p uuid; n int; rev bigint; initial_seq bigint; snap jsonb; invalid jsonb;
 fields_before jsonb; saved jsonb; preventive jsonb;
begin
 select user_id into strict d from mesa_private.memberships where active and role='director' limit 1;
 select user_id into strict p from mesa_private.memberships where active and role='player' limit 1;
 if has_table_privilege('authenticated','public.session_signal','UPDATE')
    or has_function_privilege('anon','public.session_action(text,uuid,jsonb)','EXECUTE') then
   raise exception 'Unexpected write privileges';
 end if;
 update public.session_signal set pressure=0 where singleton returning pressure_revision,seq into strict rev,initial_seq;
 select jsonb_agg(f order by character_id,field) into fields_before from public.sheet_fields f;
 perform set_config('request.jwt.claim.sub', d::text, true);
 perform set_config('role','authenticated',true);
 for n in 1..12 loop
   perform public.session_action('pressure',gen_random_uuid(),jsonb_build_object('value',n,'revision',rev+n-1));
   snap:=public.session_sync(true);
   if (snap->>'pressure')::int is distinct from n or (snap->>'pressure_revision')::bigint is distinct from rev+n
      or not (snap ?& array['episodes','tests','recent']) then raise exception 'Bad snapshot at %', n; end if;
 end loop;
 if (select seq from public.session_signal where singleton) is distinct from initial_seq+12 then raise exception 'Signal mismatch'; end if;
 for invalid in select * from jsonb_array_elements('[-1,13,1.5,"11",false,null]') loop
   begin
     perform public.session_action('pressure',gen_random_uuid(),jsonb_build_object('value',invalid,'revision',rev+12));
     raise exception 'Invalid level accepted';
   exception when invalid_parameter_value then null; end;
 end loop;
 begin
   perform public.session_action('pressure',gen_random_uuid(),jsonb_build_object('value',9,'revision',rev+12));
   raise exception 'Multiple steps accepted';
 exception when serialization_failure then null; end;
 begin
   perform public.session_action('pressure',gen_random_uuid(),jsonb_build_object('value',11,'revision',rev));
   raise exception 'Stale request accepted';
 exception when serialization_failure then null; end;
 perform set_config('request.jwt.claim.sub', p::text, true);
 if (public.session_sync(false)->>'pressure')::int is distinct from 12 then raise exception 'Player snapshot missing'; end if;
 begin
   perform public.session_action('pressure',gen_random_uuid(),jsonb_build_object('value',11,'revision',rev+12));
   raise exception 'Player write accepted';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub', d::text, true);
 saved:=public.export_game();
 if ((saved->>'data')::jsonb->>'pressure')::int is distinct from 12 then raise exception 'Export mismatch'; end if;
 perform public.session_action('pressure',gen_random_uuid(),jsonb_build_object('value',11,'revision',rev+12));
 if (public.session_sync(true)->>'pressure')::int is distinct from 11 then raise exception 'Decrement failed'; end if;
 reset role;
 if fields_before is distinct from (select jsonb_agg(f order by character_id,field) from public.sheet_fields f) then
   raise exception 'Pressure changed sheet fields';
 end if;
 preventive:=public.export_game();
 perform public.restore_game(saved,(preventive->>'id')::uuid);
 if (public.session_sync(true)->>'pressure')::int is distinct from 12 then raise exception 'Restore mismatch'; end if;
 -- Simulate a signed pre-047 copy in this rollback-only transaction.
 saved:=public.export_game();
 saved:=jsonb_set(saved,'{data}',to_jsonb(((saved->>'data')::jsonb-'pressure')::text));
 update mesa_private.game_copies set fingerprint=sha256(convert_to(saved->>'data','UTF8')) where id=(saved->>'id')::uuid;
 preventive:=public.export_game();
 perform public.restore_game(saved,(preventive->>'id')::uuid);
 if (public.session_sync(true)->>'pressure')::int is distinct from 12 then raise exception 'Legacy copy reset pressure'; end if;
end $test$;
select 'pressure ok' as result;
rollback;
