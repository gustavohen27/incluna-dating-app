-- Serialize unlike/delete operations before the row is removed.
-- The AFTER DELETE conversation trigger is retained for lifecycle synchronization,
-- but acquiring the pair lock only there is too late to serialize the deletion itself.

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

  -- DELETE obtains the same pair lock before PostgreSQL removes the like row.
  RETURN OLD;
END;
$function$;

DROP TRIGGER IF EXISTS likes_pair_delete_lock_guard ON public.likes;
CREATE TRIGGER likes_pair_delete_lock_guard
BEFORE DELETE ON public.likes
FOR EACH ROW
EXECUTE FUNCTION private.guard_like_pair_lock();
