-- Preserve existing function definitions and permissions.
DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('session_action','roll_command','restore_game','episode_notes') AND p.prosrc LIKE '%update public.session_signal set seq=seq+1;%'
  LOOP
    EXECUTE replace(pg_get_functiondef(f.oid),'update public.session_signal set seq=seq+1;','update public.session_signal set seq=seq+1 where singleton=true;');
  END LOOP;
END $$;
