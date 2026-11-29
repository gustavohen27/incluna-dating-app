-- Incluna: serialize Storage object creation against account deletion.
-- REVIEW THIS SCRIPT BEFORE RUNNING IT IN SUPABASE SQL EDITOR.
-- Stored outside supabase/migrations because this repository has no migration history.

BEGIN;

CREATE TABLE IF NOT EXISTS public.account_deletion_state (
    user_id uuid PRIMARY KEY
        REFERENCES auth.users (id)
        ON DELETE CASCADE,
    status text NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'deleting')),
    created_at timestamptz NOT NULL DEFAULT now(),
    deletion_started_at timestamptz,
    CONSTRAINT account_deletion_state_status_timestamp_check
        CHECK (
            (status = 'active' AND deletion_started_at IS NULL)
            OR
            (status = 'deleting' AND deletion_started_at IS NOT NULL)
        )
);

ALTER TABLE public.account_deletion_state ENABLE ROW LEVEL SECURITY;

-- No direct client access. The Edge Function uses service_role.
REVOKE ALL ON TABLE public.account_deletion_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.account_deletion_state TO service_role;

-- Fast RLS gate. The row lock is deliberately acquired by the Storage trigger
-- below, not here: Storage performs its RLS permission probe inside a savepoint.
CREATE OR REPLACE FUNCTION public.account_can_write()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
    SELECT
        auth.uid() IS NOT NULL
        AND EXISTS (
            SELECT 1
              FROM public.account_deletion_state AS state
             WHERE state.user_id = auth.uid()
               AND state.status = 'active'
        );
$function$;

ALTER FUNCTION public.account_can_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.account_can_write()
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_can_write() TO authenticated;

-- This trigger runs again on Storage's real metadata INSERT, not only during
-- its rolled-back permission probe. FOR SHARE is then held until that INSERT
-- transaction commits, so the deletion UPDATE must wait for an in-flight write.
CREATE OR REPLACE FUNCTION public.guard_photo_storage_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    owner_folder text;
    owner_user_id uuid;
    account_status text;
BEGIN
    IF NEW.bucket_id IS DISTINCT FROM 'photos' THEN
        RETURN NEW;
    END IF;

    owner_folder := split_part(NEW.name, '/', 1);

    BEGIN
        owner_user_id := owner_folder::uuid;
    EXCEPTION
        WHEN invalid_text_representation THEN
            RAISE EXCEPTION 'Photo object path must start with an account UUID'
                USING ERRCODE = '42501';
    END;

    SELECT state.status
      INTO account_status
      FROM public.account_deletion_state AS state
     WHERE state.user_id = owner_user_id
     FOR SHARE;

    IF account_status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'Photo upload is not allowed for this account'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.guard_photo_storage_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_photo_storage_insert()
    FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_photo_upload_during_account_deletion
    ON storage.objects;

CREATE TRIGGER guard_photo_upload_during_account_deletion
BEFORE INSERT ON storage.objects
FOR EACH ROW
WHEN (NEW.bucket_id = 'photos')
EXECUTE FUNCTION public.guard_photo_storage_insert();

CREATE OR REPLACE FUNCTION public.initialize_account_deletion_state()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
    INSERT INTO public.account_deletion_state (user_id, status)
    VALUES (NEW.id, 'active')
    ON CONFLICT (user_id) DO NOTHING;

    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.initialize_account_deletion_state() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.initialize_account_deletion_state()
    FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS initialize_account_deletion_state_after_insert
    ON auth.users;

CREATE TRIGGER initialize_account_deletion_state_after_insert
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.initialize_account_deletion_state();

-- Backfill accounts that existed before this protection was installed.
INSERT INTO public.account_deletion_state (user_id, status)
SELECT users.id, 'active'
  FROM auth.users AS users
ON CONFLICT (user_id) DO NOTHING;

-- Storage RLS keeps ownership and adds an early account-state rejection.
DROP POLICY IF EXISTS "upload own photos" ON storage.objects;

CREATE POLICY "upload own photos"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.account_can_write()
);

-- Prevent a profile from being created after deletion has started.
DROP POLICY IF EXISTS "insert own profile" ON public.people;

CREATE POLICY "insert own profile"
ON public.people
FOR INSERT
TO authenticated
WITH CHECK (
    user_id = auth.uid()
    AND public.account_can_write()
);

-- Defense in depth for photo metadata registration.
DROP POLICY IF EXISTS "insert own profile photos" ON public.profile_photos;

CREATE POLICY "insert own profile photos"
ON public.profile_photos
FOR INSERT
TO authenticated
WITH CHECK (
    is_public = false
    AND EXISTS (
        SELECT 1
          FROM public.people AS p
         WHERE p.id = profile_photos.profile_id
           AND p.user_id = auth.uid()
           AND split_part(profile_photos.path, '/', 1) = auth.uid()::text
    )
    AND public.account_can_write()
);

COMMIT;
