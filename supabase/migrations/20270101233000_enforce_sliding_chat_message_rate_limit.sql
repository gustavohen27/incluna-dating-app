-- Enforce a true per-user sliding window using committed message rows.
-- The advisory lock serializes sends across different conversations for one user.
CREATE OR REPLACE FUNCTION private.send_message_impl(
  p_conversation_id uuid,
  p_body text,
  p_client_request_id uuid
)
RETURNS TABLE(id bigint, conversation_id uuid, sender_profile_id bigint, body text, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_conversation public.conversations%ROWTYPE;
  v_sender_profile_id bigint;
  v_one bigint;
  v_two bigint;
  v_body text;
  v_message_count integer;
  v_recent_message_count bigint;
  v_link_count integer;
  v_existing public.messages%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL
     OR NOT private.account_can_write_impl()
     OR NOT private.session_is_active_impl() THEN
    RAISE EXCEPTION 'authentication_required' USING errcode = '42501';
  END IF;

  IF p_client_request_id IS NULL OR p_body IS NULL OR octet_length(p_body) > 16000 THEN
    RAISE EXCEPTION 'invalid_message_body' USING errcode = '22023';
  END IF;

  v_body := regexp_replace(p_body, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  IF char_length(v_body) < 1 OR char_length(v_body) > 4000
     OR translate(v_body, chr(9) || chr(10) || chr(13), '') ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'invalid_message_body' USING errcode = '22023';
  END IF;

  IF v_body ~* '(^|[[:space:]])(javascript|data|vbscript|file|ftp):' THEN
    RAISE EXCEPTION 'unsupported_message_link' USING errcode = '22023';
  END IF;

  SELECT count(*) INTO v_link_count
  FROM regexp_matches(v_body, '(?i)https?://[^[:space:]<>]+', 'g');
  IF v_link_count > 3 THEN
    RAISE EXCEPTION 'too_many_message_links' USING errcode = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM regexp_matches(v_body, '(?i)https?://[^[:space:]<>]+', 'g') AS link(parts)
    WHERE octet_length(link.parts[1]) > 2048
       OR link.parts[1] ~* '^https?://[^/?#@]+@'
  ) THEN
    RAISE EXCEPTION 'invalid_message_link' USING errcode = '22023';
  END IF;

  SELECT p.id INTO v_sender_profile_id
  FROM public.people AS p
  WHERE p.user_id = auth.uid();

  IF v_sender_profile_id IS NULL THEN
    RAISE EXCEPTION 'conversation_not_available' USING errcode = '42501';
  END IF;

  SELECT c.participant_one_id, c.participant_two_id INTO v_one, v_two
  FROM public.conversations AS c
  WHERE c.id = p_conversation_id;

  IF v_one IS NULL OR v_two IS NULL OR v_sender_profile_id NOT IN (v_one, v_two) THEN
    RAISE EXCEPTION 'conversation_not_available' USING errcode = '42501';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  SELECT c.* INTO v_conversation
  FROM public.conversations AS c
  WHERE c.id = p_conversation_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_conversation.participant_one_id IS DISTINCT FROM v_one
     OR v_conversation.participant_two_id IS DISTINCT FROM v_two
     OR v_conversation.status <> 'active'
     OR NOT private.session_is_active_impl()
     OR NOT EXISTS (
       SELECT 1 FROM public.account_deletion_state AS state
       JOIN public.people AS p ON p.user_id = state.user_id
       WHERE p.id = v_sender_profile_id AND state.status = 'active'
     )
     OR NOT EXISTS (
       SELECT 1 FROM public.people AS p
       JOIN public.account_deletion_state AS state
         ON state.user_id = p.user_id AND state.status = 'active'
       WHERE p.id = v_one
     )
     OR NOT EXISTS (
       SELECT 1 FROM public.people AS p
       JOIN public.account_deletion_state AS state
         ON state.user_id = p.user_id AND state.status = 'active'
       WHERE p.id = v_two
     )
     OR NOT EXISTS (SELECT 1 FROM public.likes AS l WHERE l.from_id = v_one AND l.to_id = v_two)
     OR NOT EXISTS (SELECT 1 FROM public.likes AS l WHERE l.from_id = v_two AND l.to_id = v_one)
     OR EXISTS (
       SELECT 1 FROM public.blocks AS b
       WHERE (b.blocker_id = v_one AND b.blocked_id = v_two)
          OR (b.blocker_id = v_two AND b.blocked_id = v_one)
     ) THEN
    RAISE EXCEPTION 'conversation_not_available' USING errcode = '42501';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(auth.uid()::text || ':' || p_client_request_id::text, 1)
  );

  SELECT m.* INTO v_existing
  FROM public.messages AS m
  WHERE m.sender_profile_id = v_sender_profile_id
    AND m.client_request_id = p_client_request_id;

  IF FOUND THEN
    IF v_existing.conversation_id IS DISTINCT FROM p_conversation_id
       OR v_existing.body IS DISTINCT FROM v_body THEN
      RAISE EXCEPTION 'idempotency_key_conflict' USING errcode = '22023';
    END IF;
    RETURN QUERY SELECT v_existing.id, v_existing.conversation_id, v_existing.sender_profile_id,
                        v_existing.body, v_existing.created_at;
    RETURN;
  END IF;

  -- Retain the legacy counter for compatibility/observability; enforcement below
  -- uses message timestamps so the actual limit is a sliding, not fixed, window.
  INSERT INTO private.message_send_rate_limits (user_id, window_started_at, message_count)
  VALUES (auth.uid(), clock_timestamp(), 1)
  ON CONFLICT (user_id) DO UPDATE
    SET window_started_at = CASE
          WHEN private.message_send_rate_limits.window_started_at <= clock_timestamp() - interval '1 minute'
            THEN clock_timestamp()
          ELSE private.message_send_rate_limits.window_started_at
        END,
        message_count = CASE
          WHEN private.message_send_rate_limits.window_started_at <= clock_timestamp() - interval '1 minute'
            THEN 1
          ELSE private.message_send_rate_limits.message_count + 1
        END
  RETURNING message_count INTO v_message_count;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(auth.uid()::text || ':chat-message-sliding-limit', 2)
  );

  SELECT count(*) INTO v_recent_message_count
  FROM public.messages AS m
  WHERE m.sender_profile_id = v_sender_profile_id
    AND m.created_at > clock_timestamp() - interval '1 minute';

  IF v_recent_message_count >= 30 THEN
    RAISE EXCEPTION 'message_rate_limited' USING errcode = 'P0001';
  END IF;

  RETURN QUERY
  INSERT INTO public.messages (conversation_id, sender_profile_id, body, client_request_id)
  VALUES (p_conversation_id, v_sender_profile_id, v_body, p_client_request_id)
  RETURNING public.messages.id, public.messages.conversation_id,
            public.messages.sender_profile_id, public.messages.body, public.messages.created_at;
END;
$function$;

REVOKE ALL ON FUNCTION private.send_message_impl(uuid, text, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.send_message_impl(uuid, text, uuid)
  TO postgres, service_role;
