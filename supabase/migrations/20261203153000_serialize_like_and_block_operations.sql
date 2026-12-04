CREATE OR REPLACE FUNCTION private.guard_like_pair_lock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_viewer_profile_id bigint;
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

  IF v_viewer_profile_id IS NULL
     OR NEW.from_id IS DISTINCT FROM v_viewer_profile_id
     OR NEW.to_id IS NULL
     OR NEW.to_id = v_viewer_profile_id THEN
    RAISE EXCEPTION 'like_not_allowed' USING errcode = '42501';
  END IF;

  v_one := least(v_viewer_profile_id, NEW.to_id);
  v_two := greatest(v_viewer_profile_id, NEW.to_id);

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  -- This is deliberately a fresh query in a VOLATILE trigger function.
  -- Do not replace it with can_like_profile_impl(): that helper is STABLE
  -- and can retain the INSERT statement's snapshot while waiting for the lock.
  IF EXISTS (
    SELECT 1
    FROM public.blocks AS b
    WHERE (b.blocker_id = v_one AND b.blocked_id = v_two)
       OR (b.blocker_id = v_two AND b.blocked_id = v_one)
  ) THEN
    RAISE EXCEPTION 'like_not_allowed' USING errcode = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.guard_like_pair_lock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS likes_pair_lock_guard ON public.likes;

CREATE TRIGGER likes_pair_lock_guard
BEFORE INSERT ON public.likes
FOR EACH ROW
EXECUTE FUNCTION private.guard_like_pair_lock();
