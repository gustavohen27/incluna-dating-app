-- Close direct client-side photo upload and metadata-insert paths.
-- The Next.js server route performs validation and uses a server-only secret key.

DROP POLICY IF EXISTS "upload own photos" ON storage.objects;
DROP POLICY IF EXISTS "insert own profile photos" ON public.profile_photos;

REVOKE INSERT ON public.profile_photos FROM authenticated;
GRANT INSERT, DELETE ON public.profile_photos TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.profile_photos_id_seq TO service_role;

ALTER TABLE public.profile_photos
  DROP CONSTRAINT IF EXISTS profile_photos_position_nonnegative;
ALTER TABLE public.profile_photos
  ADD CONSTRAINT profile_photos_position_range
  CHECK ("position" BETWEEN 0 AND 5);

CREATE OR REPLACE FUNCTION public.guard_profile_photo_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    owner_user_id uuid;
    account_status text;
    latest_photo_consent boolean;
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

    -- Serialize with consent changes. record_profile_consent locks this same profile row.
    PERFORM 1
      FROM public.people AS profile
     WHERE profile.id = NEW.profile_id
       AND profile.user_id = owner_user_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Profile photo owner could not be verified'
            USING ERRCODE = '42501';
    END IF;

    SELECT event.granted
      INTO latest_photo_consent
      FROM private.consent_events AS event
     WHERE event.user_id = owner_user_id
       AND event.consent_type = 'photos'
     ORDER BY event.id DESC
     LIMIT 1;

    IF latest_photo_consent IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Active photo consent is required'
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
    latest_photo_consent boolean;
    existing_object_count bigint;
    owner_profile_id bigint;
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
     FOR UPDATE;

    IF account_status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'Photo upload is not allowed for this account'
            USING ERRCODE = '42501';
    END IF;

    -- The same profile row is locked by record_profile_consent.
    SELECT profile.id
      INTO owner_profile_id
      FROM public.people AS profile
     WHERE profile.user_id = owner_user_id
     FOR UPDATE;

    IF owner_profile_id IS NULL THEN
        RAISE EXCEPTION 'An existing profile is required for photo upload'
            USING ERRCODE = '42501';
    END IF;

    SELECT event.granted
      INTO latest_photo_consent
      FROM private.consent_events AS event
     WHERE event.user_id = owner_user_id
       AND event.consent_type = 'photos'
     ORDER BY event.id DESC
     LIMIT 1;

    IF latest_photo_consent IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'Active photo consent is required'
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
