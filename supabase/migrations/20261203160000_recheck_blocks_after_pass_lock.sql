-- Recheck blocks with a fresh VOLATILE PL/pgSQL query after acquiring the pair lock.
-- can_like_profile_impl() is STABLE; it remains useful for eligibility checks,
-- but its statement snapshot must not be the final authority for concurrent blocks.

CREATE OR REPLACE FUNCTION private.pass_profile_impl(p_target_profile_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_viewer_profile_id bigint;
  v_one bigint;
  v_two bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT private.account_can_write_impl() THEN
    RAISE EXCEPTION 'authentication_required' USING errcode = '42501';
  END IF;

  SELECT p.id INTO v_viewer_profile_id
  FROM public.people AS p
  WHERE p.user_id = auth.uid();

  IF v_viewer_profile_id IS NULL
     OR p_target_profile_id IS NULL
     OR p_target_profile_id = v_viewer_profile_id THEN
    RAISE EXCEPTION 'profile_not_available_to_pass' USING errcode = '42501';
  END IF;

  v_one := least(v_viewer_profile_id, p_target_profile_id);
  v_two := greatest(v_viewer_profile_id, p_target_profile_id);

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  IF NOT private.can_like_profile_impl(p_target_profile_id) THEN
    RAISE EXCEPTION 'profile_not_available_to_pass' USING errcode = '42501';
  END IF;

  -- Fresh query after the lock: do not rely solely on the STABLE helper's snapshot.
  IF EXISTS (
    SELECT 1
    FROM public.blocks AS b
    WHERE (b.blocker_id = v_one AND b.blocked_id = v_two)
       OR (b.blocker_id = v_two AND b.blocked_id = v_one)
  ) THEN
    RAISE EXCEPTION 'profile_not_available_to_pass' USING errcode = '42501';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.likes AS l
    WHERE l.from_id = v_viewer_profile_id
      AND l.to_id = p_target_profile_id
  ) THEN
    RAISE EXCEPTION 'profile_already_liked' USING errcode = '23505';
  END IF;

  INSERT INTO private.profile_passes(passer_id, passed_id)
  VALUES (v_viewer_profile_id, p_target_profile_id)
  ON CONFLICT (passer_id, passed_id) DO NOTHING;
END;
$function$;
