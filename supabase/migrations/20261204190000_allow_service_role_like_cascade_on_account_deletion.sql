-- Allow trusted service-role account deletion to cascade through likes
-- without weakening authenticated users' like ownership checks.
--
-- The profile deletion Edge Function uses the service-role JWT. Deleting a
-- public.people row cascades to public.likes, whose BEFORE DELETE trigger
-- must still take the pair advisory lock but must not require auth.uid().

CREATE OR REPLACE FUNCTION private.guard_like_pair_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_viewer_profile_id bigint;
  v_from_id bigint;
  v_to_id bigint;
  v_one bigint;
  v_two bigint;
BEGIN
  IF TG_OP = 'DELETE'
     AND auth.role() = 'service_role' THEN
    v_from_id := OLD.from_id;
    v_to_id := OLD.to_id;

    IF v_from_id IS NULL OR v_to_id IS NULL OR v_from_id = v_to_id THEN
      RAISE EXCEPTION 'invalid_like_pair' USING errcode = '23514';
    END IF;

    v_one := least(v_from_id, v_to_id);
    v_two := greatest(v_from_id, v_to_id);

    -- Preserve the same pair serialization used by user-initiated unlike,
    -- block, and relationship operations before the cascade removes the row.
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
    );

    RETURN OLD;
  END IF;

  IF auth.uid() IS NULL OR NOT private.account_can_write_impl() THEN
    RAISE EXCEPTION 'authentication_required' USING errcode = '42501';
  END IF;

  SELECT p.id
    INTO v_viewer_profile_id
  FROM public.people AS p
  WHERE p.user_id = auth.uid();

  IF v_viewer_profile_id IS NULL THEN
    RAISE EXCEPTION 'like_not_allowed' USING errcode = '42501';
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_from_id := NEW.from_id;
    v_to_id := NEW.to_id;

    IF v_from_id IS DISTINCT FROM v_viewer_profile_id
       OR v_to_id IS NULL
       OR v_to_id = v_viewer_profile_id THEN
      RAISE EXCEPTION 'like_not_allowed' USING errcode = '42501';
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    v_from_id := OLD.from_id;
    v_to_id := OLD.to_id;

    IF v_from_id IS DISTINCT FROM v_viewer_profile_id
       OR v_to_id IS NULL
       OR v_to_id = v_viewer_profile_id THEN
      RAISE EXCEPTION 'like_not_allowed' USING errcode = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'unsupported_like_operation' USING errcode = '42501';
  END IF;

  v_one := least(v_from_id, v_to_id);
  v_two := greatest(v_from_id, v_to_id);

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  IF TG_OP = 'INSERT' THEN
    -- Keep this as a fresh query in a VOLATILE trigger function.
    -- A STABLE helper can retain the statement snapshot while waiting for the lock.
    IF EXISTS (
      SELECT 1
      FROM public.blocks AS b
      WHERE (b.blocker_id = v_one AND b.blocked_id = v_two)
         OR (b.blocker_id = v_two AND b.blocked_id = v_one)
    ) THEN
      RAISE EXCEPTION 'like_not_allowed' USING errcode = '42501';
    END IF;

    RETURN NEW;
  END IF;

  -- User-initiated DELETE still requires the owner and active account above.
  RETURN OLD;
END;
$function$;

REVOKE ALL ON FUNCTION private.guard_like_pair_lock()
FROM PUBLIC, anon, authenticated;
