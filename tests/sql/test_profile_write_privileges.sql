-- Verify that profile writes can only use the validated RPC.
-- Run in Supabase SQL Editor as a privileged role. This script is read-only.

DO $test$
BEGIN
  IF has_table_privilege('anon', 'public.people', 'SELECT') THEN
    RAISE EXCEPTION 'Anonymous users must not be able to read profiles directly';
  END IF;

  IF NOT has_table_privilege('authenticated', 'public.people', 'SELECT') THEN
    RAISE EXCEPTION 'Authenticated users must retain own-profile SELECT access';
  END IF;

  IF has_table_privilege('authenticated', 'public.people', 'INSERT')
     OR has_table_privilege('authenticated', 'public.people', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.people', 'DELETE') THEN
    RAISE EXCEPTION 'Direct profile table writes must remain revoked';
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'public.create_my_profile(text,integer,text,text,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Authenticated users must be able to call create_my_profile';
  END IF;

  IF has_function_privilege(
    'anon',
    'public.create_my_profile(text,integer,text,text,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Anonymous users must not be able to call create_my_profile';
  END IF;
END;
$test$;
