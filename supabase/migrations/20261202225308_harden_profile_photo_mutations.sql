-- Restrict profile-photo mutation to trusted server routes.
DROP POLICY IF EXISTS "delete own photos" ON storage.objects;
DROP POLICY IF EXISTS "delete own profile photos" ON public.profile_photos;

REVOKE DELETE ON public.profile_photos FROM authenticated;

-- The application uses the private photos bucket only. Upload and deletion
-- are performed by server routes with the server-only secret key.
REVOKE INSERT, UPDATE, DELETE
ON storage.objects
FROM anon, authenticated;

REVOKE INSERT (
  id, bucket_id, name, owner, created_at, updated_at,
  last_accessed_at, metadata, path_tokens, version,
  owner_id, user_metadata, archived_at,
  is_delete_marker, is_versioned
),
UPDATE (
  id, bucket_id, name, owner, created_at, updated_at,
  last_accessed_at, metadata, path_tokens, version,
  owner_id, user_metadata, archived_at,
  is_delete_marker, is_versioned
)
ON storage.objects
FROM anon, authenticated;

-- Keep profile-photo metadata changes narrowly scoped to visibility and order.
REVOKE UPDATE ON public.profile_photos FROM authenticated;

REVOKE UPDATE (
  id, profile_id, path, is_public, position, created_at
)
ON public.profile_photos
FROM authenticated;

GRANT UPDATE (is_public, position)
ON public.profile_photos
TO authenticated;
