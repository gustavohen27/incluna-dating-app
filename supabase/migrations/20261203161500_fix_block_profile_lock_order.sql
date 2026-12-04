-- Serialize block_profile in the same order as relationship mutations:
-- acquire the pair advisory lock before taking a row lock on the viewer's people row.
-- This prevents a deadlock where pass_profile holds the pair lock and waits for
-- the blocker's people row through the profile_passes FK while block_profile
-- holds that row and waits for the pair lock.

CREATE OR REPLACE FUNCTION public.block_profile(p_target_profile_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_viewer_id bigint;
  v_locked_viewer_id bigint;
  v_target_user_id uuid;
  v_one bigint;
  v_two bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT private.account_can_write_impl() THEN
    RAISE EXCEPTION 'authentication_required' USING errcode = '42501';
  END IF;

  -- Read the viewer profile without locking; the pair lock must come first.
  SELECT p.id
    INTO v_viewer_id
  FROM public.people AS p
  WHERE p.user_id = auth.uid();

  SELECT p.user_id
    INTO v_target_user_id
  FROM public.people AS p
  WHERE p.id = p_target_profile_id;

  IF v_viewer_id IS NULL
     OR p_target_profile_id IS NULL
     OR p_target_profile_id = v_viewer_id
     OR v_target_user_id IS NULL
     OR NOT EXISTS (
       SELECT 1
       FROM public.account_deletion_state AS state
       WHERE state.user_id = v_target_user_id
         AND state.status = 'active'
     ) THEN
    RAISE EXCEPTION 'profile_not_available_to_block' USING errcode = '42501';
  END IF;

  v_one := LEAST(v_viewer_id, p_target_profile_id);
  v_two := GREATEST(v_viewer_id, p_target_profile_id);

  -- All pair-scoped relationship operations acquire this lock before row locks.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  -- Preserve serialization with account deletion, but only after the pair lock.
  SELECT p.id
    INTO v_locked_viewer_id
  FROM public.people AS p
  WHERE p.id = v_viewer_id
    AND p.user_id = auth.uid()
  FOR UPDATE;

  IF v_locked_viewer_id IS NULL OR NOT private.account_can_write_impl() THEN
    RAISE EXCEPTION 'authentication_required' USING errcode = '42501';
  END IF;

  -- Recheck target activity after waiting for the pair lock.
  IF NOT EXISTS (
    SELECT 1
    FROM public.people AS p
    JOIN public.account_deletion_state AS state
      ON state.user_id = p.user_id
    WHERE p.id = p_target_profile_id
      AND state.status = 'active'
  ) THEN
    RAISE EXCEPTION 'profile_not_available_to_block' USING errcode = '42501';
  END IF;

  INSERT INTO public.blocks(blocker_id, blocked_id)
  VALUES (v_viewer_id, p_target_profile_id)
  ON CONFLICT (blocker_id, blocked_id) DO NOTHING;
END;
$function$;

REVOKE ALL ON FUNCTION public.block_profile(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.block_profile(bigint) TO authenticated;
