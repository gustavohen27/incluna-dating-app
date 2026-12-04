-- Keep unblock operations on the same lock order as block/pass/like operations:
-- acquire the pair advisory lock before taking a people row lock.
CREATE OR REPLACE FUNCTION public.unblock_profile(p_target_profile_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_viewer_id bigint;
  v_locked_viewer_id bigint;
  v_one bigint;
  v_two bigint;
  v_deleted integer;
  v_restored_conversation_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT private.account_can_write_impl() THEN
    RAISE EXCEPTION 'authentication_required' USING errcode = '42501';
  END IF;

  -- Read identifiers without a row lock; pair lock must be acquired first.
  SELECT p.id
    INTO v_viewer_id
  FROM public.people AS p
  WHERE p.user_id = auth.uid();

  IF v_viewer_id IS NULL
     OR p_target_profile_id IS NULL
     OR p_target_profile_id = v_viewer_id
     OR NOT EXISTS (
       SELECT 1 FROM public.people AS p
       WHERE p.id = p_target_profile_id
     ) THEN
    RAISE EXCEPTION 'profile_not_available' USING errcode = '42501';
  END IF;

  v_one := LEAST(v_viewer_id, p_target_profile_id);
  v_two := GREATEST(v_viewer_id, p_target_profile_id);

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  -- Preserve serialization with account deletion after acquiring pair lock.
  SELECT p.id
    INTO v_locked_viewer_id
  FROM public.people AS p
  WHERE p.id = v_viewer_id
    AND p.user_id = auth.uid()
  FOR UPDATE;

  IF v_locked_viewer_id IS NULL OR NOT private.account_can_write_impl() THEN
    RAISE EXCEPTION 'authentication_required' USING errcode = '42501';
  END IF;

  -- Recheck target existence after waiting for the pair lock.
  IF NOT EXISTS (
    SELECT 1 FROM public.people AS p
    WHERE p.id = p_target_profile_id
  ) THEN
    RAISE EXCEPTION 'profile_not_available' USING errcode = '42501';
  END IF;

  DELETE FROM public.blocks
  WHERE blocker_id = v_viewer_id
    AND blocked_id = p_target_profile_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted = 0 THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.blocks
    WHERE blocker_id = p_target_profile_id
      AND blocked_id = v_viewer_id
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.likes WHERE from_id = v_one AND to_id = v_two)
     AND EXISTS (SELECT 1 FROM public.likes WHERE from_id = v_two AND to_id = v_one)
     AND NOT EXISTS (
       SELECT 1 FROM public.blocks
       WHERE (blocker_id = v_one AND blocked_id = v_two)
          OR (blocker_id = v_two AND blocked_id = v_one)
     ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.conversations
      WHERE participant_one_id = v_one
        AND participant_two_id = v_two
        AND status = 'active'
    ) THEN
      UPDATE public.conversations
      SET status = 'active', ended_at = NULL, ended_reason = NULL
      WHERE id = (
        SELECT id
        FROM public.conversations
        WHERE participant_one_id = v_one
          AND participant_two_id = v_two
          AND status = 'ended'
          AND ended_reason = 'blocked'
        ORDER BY ended_at DESC NULLS LAST, created_at DESC
        LIMIT 1
        FOR UPDATE
      )
      RETURNING id INTO v_restored_conversation_id;

      IF v_restored_conversation_id IS NOT NULL THEN
        PERFORM private.mark_conversation_history_read_impl(v_restored_conversation_id);
      END IF;
    END IF;
  END IF;
END;
$function$;
