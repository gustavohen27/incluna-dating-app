ALTER FUNCTION public.discover_profiles() SECURITY DEFINER;
ALTER FUNCTION public.discover_profiles() SET search_path TO 'pg_catalog', 'private';

ALTER FUNCTION public.discover_profiles_filtered(jsonb, text) SECURITY DEFINER;
ALTER FUNCTION public.discover_profiles_filtered(jsonb, text) SET search_path TO 'pg_catalog', 'private';

ALTER FUNCTION public.discover_profile_photos() SECURITY DEFINER;
ALTER FUNCTION public.discover_profile_photos() SET search_path TO 'pg_catalog', 'private';

ALTER FUNCTION public.can_view_profile_photo(text) SECURITY DEFINER;
ALTER FUNCTION public.can_view_profile_photo(text) SET search_path TO 'pg_catalog', 'private';

REVOKE EXECUTE ON FUNCTION private.discover_profiles_impl() FROM authenticated;
REVOKE EXECUTE ON FUNCTION private.discover_profiles_filtered_impl(jsonb, text) FROM authenticated;
REVOKE EXECUTE ON FUNCTION private.discover_profile_photos_impl() FROM authenticated;
REVOKE EXECUTE ON FUNCTION private.profile_is_discoverable_impl(bigint) FROM authenticated;
