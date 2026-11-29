-- Incluna: enforce the six-photo account limit in Storage and photo metadata.
-- Review before applying. This script changes trigger behavior only; it does not
-- modify existing photo rows or Storage objects.
--
-- Both insert paths lock the account_deletion_state row FOR UPDATE before
-- counting. This serializes concurrent inserts for the same account and remains
-- mutually exclusive with the account-deletion lock.

BEGIN;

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
    existing_object_count bigint;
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

    -- Use an exclusive row lock rather than FOR SHARE: uploads for one account
    -- must serialize so two simultaneous requests cannot both observe a free slot.
    -- The same row is used by account deletion, preserving the existing race guard.
    SELECT state.status
      INTO account_status
      FROM public.account_deletion_state AS state
     WHERE state.user_id = owner_user_id
     FOR UPDATE;

    IF account_status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'Photo upload is not allowed for this account'
            USING ERRCODE = '42501';
    END IF;

    SELECT count(*)
      INTO existing_object_count
      FROM storage.objects AS object
     WHERE object.bucket_id = 'photos'
       AND split_part(object.name, '/', 1) = owner_folder
       AND object.name <> owner_folder || '/.emptyFolderPlaceholder'
       AND object.archived_at IS NULL
       AND object.is_delete_marker = false;

    IF existing_object_count >= 6 THEN
        RAISE EXCEPTION 'A profile can have at most 6 photos'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.guard_photo_storage_insert() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_photo_storage_insert()
    FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_profile_photo_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    owner_user_id uuid;
    account_status text;
    existing_photo_count bigint;
BEGIN
    SELECT profile.user_id
      INTO owner_user_id
      FROM public.people AS profile
     WHERE profile.id = NEW.profile_id;

    IF owner_user_id IS NULL THEN
        RAISE EXCEPTION 'Profile photo must belong to an existing account'
            USING ERRCODE = '42501';
    END IF;

    IF split_part(NEW.path, '/', 1) IS DISTINCT FROM owner_user_id::text THEN
        RAISE EXCEPTION 'Profile photo path must belong to the profile owner'
            USING ERRCODE = '42501';
    END IF;

    SELECT state.status
      INTO account_status
      FROM public.account_deletion_state AS state
     WHERE state.user_id = owner_user_id
     FOR UPDATE;

    IF account_status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'Photo registration is not allowed for this account'
            USING ERRCODE = '42501';
    END IF;

    SELECT count(*)
      INTO existing_photo_count
      FROM public.profile_photos AS photo
      JOIN public.people AS profile ON profile.id = photo.profile_id
     WHERE profile.user_id = owner_user_id;

    IF existing_photo_count >= 6 THEN
        RAISE EXCEPTION 'A profile can have at most 6 photos'
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$function$;

ALTER FUNCTION public.guard_profile_photo_limit() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_profile_photo_limit()
    FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_profile_photo_limit_before_insert
    ON public.profile_photos;

CREATE TRIGGER enforce_profile_photo_limit_before_insert
BEFORE INSERT ON public.profile_photos
FOR EACH ROW
EXECUTE FUNCTION public.guard_profile_photo_limit();

COMMIT;
