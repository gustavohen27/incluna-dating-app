DO $$
DECLARE
  v_definition text;
  v_replacement text := 'and p.user_id <> auth.uid()';
BEGIN
  v_definition := pg_get_functiondef('private.discover_profiles_impl()'::regprocedure);
  IF position(v_replacement in v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected discovery predicate not found; aborting migration';
  END IF;
  v_definition := replace(
    v_definition,
    v_replacement,
    v_replacement || E'\n          and private.profile_is_discoverable_impl(p.id)'
  );
  EXECUTE v_definition;
END;
$$;

ALTER FUNCTION public.discover_profiles() SECURITY INVOKER;
ALTER FUNCTION public.discover_profiles() SET search_path TO 'pg_catalog';

ALTER FUNCTION public.discover_profiles_filtered(jsonb, text) SECURITY INVOKER;
ALTER FUNCTION public.discover_profiles_filtered(jsonb, text) SET search_path TO 'pg_catalog';

ALTER FUNCTION public.discover_profile_photos() SECURITY INVOKER;
ALTER FUNCTION public.discover_profile_photos() SET search_path TO 'pg_catalog';

ALTER FUNCTION public.can_view_profile_photo(text) SECURITY INVOKER;
ALTER FUNCTION public.can_view_profile_photo(text) SET search_path TO 'pg_catalog';

GRANT EXECUTE ON FUNCTION private.discover_profiles_impl() TO authenticated;
GRANT EXECUTE ON FUNCTION private.discover_profiles_filtered_impl(jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION private.discover_profile_photos_impl() TO authenticated;
REVOKE EXECUTE ON FUNCTION private.profile_is_discoverable_impl(bigint) FROM authenticated;
