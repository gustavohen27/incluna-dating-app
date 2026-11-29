-- Incluna: serialize authenticated writes against account deletion.
-- REVIEW THIS SCRIPT BEFORE RUNNING IT IN SUPABASE SQL EDITOR.
-- It is intentionally stored outside supabase/migrations because this repository
-- currently has no migration history. Apply manually only after review.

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

CREATE OR REPLACE FUNCTION public.account_can_write()
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    current_status text;
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN false;
    END IF;

    -- Held until the surrounding Storage/PostgREST transaction ends.
    -- The deletion UPDATE conflicts with this row-level SHARE lock.
    SELECT state.status
      INTO current_status
      FROM public.account_deletion_state AS state
     WHERE state.user_id = auth.uid()
     FOR SHARE;

    RETURN COALESCE(current_status = 'active', false);
END;
$function$;

ALTER FUNCTION public.account_can_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.account_can_write() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.account_can_write() TO authenticated;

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

-- Storage uploads: keep the existing ownership and bucket restrictions,
-- adding the account-state check.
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
