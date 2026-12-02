BEGIN;

DO $$
DECLARE
  v_definition text;
BEGIN
  IF has_function_privilege('authenticated', 'private.profile_is_discoverable_impl(bigint)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated must not execute profile_is_discoverable_impl directly';
  END IF;
  IF has_function_privilege('anon', 'private.profile_is_discoverable_impl(bigint)', 'EXECUTE') THEN
    RAISE EXCEPTION 'anon must not execute profile_is_discoverable_impl';
  END IF;

  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.discover_profiles()'::regprocedure) THEN
    RAISE EXCEPTION 'public.discover_profiles must remain SECURITY INVOKER';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.discover_profiles_filtered(jsonb,text)'::regprocedure) THEN
    RAISE EXCEPTION 'public.discover_profiles_filtered must remain SECURITY INVOKER';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.discover_profile_photos()'::regprocedure) THEN
    RAISE EXCEPTION 'public.discover_profile_photos must remain SECURITY INVOKER';
  END IF;
  IF (SELECT prosecdef FROM pg_proc WHERE oid = 'public.can_view_profile_photo(text)'::regprocedure) THEN
    RAISE EXCEPTION 'public.can_view_profile_photo must remain SECURITY INVOKER';
  END IF;

  v_definition := pg_get_functiondef('private.discover_profiles_impl()'::regprocedure);
  IF position('private.profile_is_discoverable_impl(p.id)' in v_definition) = 0 THEN
    RAISE EXCEPTION 'Base discovery implementation must enforce profile discoverability';
  END IF;

  IF NOT has_function_privilege('authenticated', 'private.discover_profiles_impl()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'private.discover_profiles_filtered_impl(jsonb,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'private.discover_profile_photos_impl()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Invoker wrappers require authenticated execution on their safe implementations';
  END IF;
END;
$$;

ROLLBACK;
