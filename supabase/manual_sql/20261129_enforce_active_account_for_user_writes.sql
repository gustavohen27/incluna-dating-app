-- Enforce active accounts for user-owned write operations.
--
-- Applied manually to production on 2026-11-29.
--
-- This script documents the RLS policy changes that require
-- an account to be active before modifying or deleting
-- user-owned resources.
--
-- The account_can_write() function is defined in:
-- 20261129_account_deletion_upload_lock.sql
--
-- Existing INSERT policies already enforced account_can_write()
-- and are intentionally not recreated here.
--
-- Read policies are intentionally unchanged.

-- ============================================================
-- PEOPLE
-- ============================================================

DROP POLICY IF EXISTS "update own profile" ON public.people;

CREATE POLICY "update own profile"
ON public.people
FOR UPDATE
TO authenticated
USING (
    user_id = auth.uid()
    AND account_can_write()
)
WITH CHECK (
    user_id = auth.uid()
    AND account_can_write()
);

DROP POLICY IF EXISTS "delete own profile" ON public.people;

CREATE POLICY "delete own profile"
ON public.people
FOR DELETE
TO authenticated
USING (
    user_id = auth.uid()
    AND account_can_write()
);

-- ============================================================
-- PROFILE PHOTOS
-- ============================================================

DROP POLICY IF EXISTS "update own profile photos"
ON public.profile_photos;

CREATE POLICY "update own profile photos"
ON public.profile_photos
FOR UPDATE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.people p
        WHERE p.id = profile_photos.profile_id
          AND p.user_id = auth.uid()
          AND split_part(profile_photos.path, '/', 1)
              = auth.uid()::text
    )
    AND account_can_write()
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.people p
        WHERE p.id = profile_photos.profile_id
          AND p.user_id = auth.uid()
          AND split_part(profile_photos.path, '/', 1)
              = auth.uid()::text
    )
    AND account_can_write()
);

DROP POLICY IF EXISTS "delete own profile photos"
ON public.profile_photos;

CREATE POLICY "delete own profile photos"
ON public.profile_photos
FOR DELETE
TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.people p
        WHERE p.id = profile_photos.profile_id
          AND p.user_id = auth.uid()
    )
    AND account_can_write()
);

-- ============================================================
-- BLOCKS
-- ============================================================

DROP POLICY IF EXISTS "insert own blocks" ON public.blocks;

CREATE POLICY "insert own blocks"
ON public.blocks
FOR INSERT
TO authenticated
WITH CHECK (
    blocker_id IN (
        SELECT people.id
        FROM public.people
        WHERE people.user_id = auth.uid()
    )
    AND account_can_write()
);

DROP POLICY IF EXISTS "delete own blocks" ON public.blocks;

CREATE POLICY "delete own blocks"
ON public.blocks
FOR DELETE
TO authenticated
USING (
    blocker_id IN (
        SELECT people.id
        FROM public.people
        WHERE people.user_id = auth.uid()
    )
    AND account_can_write()
);

-- ============================================================
-- LIKES
-- ============================================================

DROP POLICY IF EXISTS "insert own likes" ON public.likes;

CREATE POLICY "insert own likes"
ON public.likes
FOR INSERT
TO authenticated
WITH CHECK (
    from_id IN (
        SELECT people.id
        FROM public.people
        WHERE people.user_id = auth.uid()
    )
    AND account_can_write()
);

DROP POLICY IF EXISTS "delete own likes" ON public.likes;

CREATE POLICY "delete own likes"
ON public.likes
FOR DELETE
TO authenticated
USING (
    from_id IN (
        SELECT people.id
        FROM public.people
        WHERE people.user_id = auth.uid()
    )
    AND account_can_write()
);

-- ============================================================
-- STORAGE OBJECTS
-- ============================================================

DROP POLICY IF EXISTS "delete own photos" ON storage.objects;

CREATE POLICY "delete own photos"
ON storage.objects
FOR DELETE
TO authenticated
USING (
    bucket_id = 'photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND account_can_write()
);
