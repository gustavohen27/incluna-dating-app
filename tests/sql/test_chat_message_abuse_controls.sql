-- Run in the Supabase SQL Editor after applying the sliding-window chat rate-limit migration.
-- This transaction changes only test data and rolls every change back.
BEGIN;

DO $test$
DECLARE
  v_conversation_id uuid;
  v_actor_user_id uuid;
  v_actor_session_id uuid;
  v_actor_profile_id bigint;
  v_other_user_id uuid;
  v_other_session_id uuid;
  v_rejected boolean;
  v_sqlstate text;
  v_message_count integer;
  v_request_id uuid;
  v_first_message_id bigint;
  v_replay_message_id bigint;
  v_test_started_at timestamptz := clock_timestamp();
  v_send_definition text := pg_get_functiondef('private.send_message_impl(uuid,text,uuid)'::regprocedure);
  i integer;
BEGIN
  IF position('message_requests' in lower(v_send_definition)) = 0
     OR position($needle$'accepted'$needle$ in lower(v_send_definition)) = 0 THEN
    RAISE EXCEPTION 'Accepted message-request conversations must remain eligible to send messages.';
  END IF;

  IF position('chat-message-sliding-limit' in v_send_definition) = 0
     OR position($needle$interval '1 minute'$needle$ in lower(v_send_definition)) = 0 THEN
    RAISE EXCEPTION 'The sliding-window per-user rate limiter is missing.';
  END IF;

  IF to_regclass('private.message_send_rate_limits') IS NOT NULL THEN
    RAISE EXCEPTION 'The obsolete fixed-window rate-limit table should have been removed.';
  END IF;

  SELECT c.id, actor.user_id, session.id, actor.id
    INTO v_conversation_id, v_actor_user_id, v_actor_session_id, v_actor_profile_id
  FROM public.conversations c
  JOIN public.people actor ON actor.id = c.participant_one_id
  JOIN auth.sessions session
    ON session.user_id = actor.user_id
   AND (session.not_after IS NULL OR session.not_after > now())
  JOIN public.account_deletion_state state
    ON state.user_id = actor.user_id AND state.status = 'active'
  WHERE c.status = 'active'
    AND (
      (EXISTS (SELECT 1 FROM public.likes l WHERE l.from_id = c.participant_one_id AND l.to_id = c.participant_two_id)
       AND EXISTS (SELECT 1 FROM public.likes l WHERE l.from_id = c.participant_two_id AND l.to_id = c.participant_one_id))
      OR EXISTS (
        SELECT 1 FROM public.message_requests r
        WHERE r.status = 'accepted'
          AND ((r.sender_profile_id = c.participant_one_id AND r.recipient_profile_id = c.participant_two_id)
            OR (r.sender_profile_id = c.participant_two_id AND r.recipient_profile_id = c.participant_one_id))
      )
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.blocks b
      WHERE (b.blocker_id = c.participant_one_id AND b.blocked_id = c.participant_two_id)
         OR (b.blocker_id = c.participant_two_id AND b.blocked_id = c.participant_one_id)
    )
  ORDER BY CASE
    WHEN EXISTS (
      SELECT 1 FROM public.message_requests r
      WHERE r.status = 'accepted'
        AND ((r.sender_profile_id = c.participant_one_id AND r.recipient_profile_id = c.participant_two_id)
          OR (r.sender_profile_id = c.participant_two_id AND r.recipient_profile_id = c.participant_one_id))
    )
    AND NOT (
      EXISTS (SELECT 1 FROM public.likes l WHERE l.from_id = c.participant_one_id AND l.to_id = c.participant_two_id)
      AND EXISTS (SELECT 1 FROM public.likes l WHERE l.from_id = c.participant_two_id AND l.to_id = c.participant_one_id)
    ) THEN 0
    ELSE 1
  END, c.created_at
  LIMIT 1;

  IF v_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Test requires an active authorized conversation and a valid participant session.';
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_actor_user_id, 'session_id', v_actor_session_id)::text,
    true
  );

  -- Clear the actor's pre-existing rate-window rows inside this rollback-only transaction.
  UPDATE public.messages
  SET created_at = clock_timestamp() - interval '2 minutes'
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, repeat('x', 16001), gen_random_uuid());
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '22023' OR SQLERRM <> 'invalid_message_body' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Oversized message payload was accepted.'; END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, '   ', gen_random_uuid());
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '22023' OR SQLERRM <> 'invalid_message_body' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Blank message was accepted.'; END IF;

  v_request_id := gen_random_uuid();
  SELECT id INTO v_first_message_id
  FROM private.send_message_impl(v_conversation_id, 'Mensagem idempotente', v_request_id);
  SELECT id INTO v_replay_message_id
  FROM private.send_message_impl(v_conversation_id, 'Mensagem idempotente', v_request_id);
  IF v_first_message_id IS DISTINCT FROM v_replay_message_id THEN
    RAISE EXCEPTION 'Idempotent replay created a different message.';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, 'Corpo diferente', v_request_id);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '22023' OR SQLERRM <> 'idempotency_key_conflict' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Idempotency key reuse with a different body was accepted.'; END IF;

  PERFORM * FROM private.send_message_impl(v_conversation_id, E'Linha um\nLinha dois\n\tLinha três', gen_random_uuid());

  -- Exclude the idempotency and multiline checks from the dedicated 30-message phase.
  UPDATE public.messages
  SET created_at = clock_timestamp() - interval '2 minutes'
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at >= v_test_started_at;

  FOR i IN 1..30 LOOP
    PERFORM * FROM private.send_message_impl(
      v_conversation_id, 'Mensagem temporária de teste ' || i::text, gen_random_uuid()
    );
  END LOOP;

  SELECT count(*)::integer INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  IF v_message_count <> 30 THEN
    RAISE EXCEPTION 'Expected exactly 30 messages in the sliding window; found %.', v_message_count;
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, 'Mensagem 31 deve ser bloqueada', gen_random_uuid());
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> 'P0001' OR SQLERRM <> 'message_rate_limited' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'The 31st message in the rolling window was accepted.'; END IF;

  -- Expire 10 test rows and prove that 10 new sends are admitted.
  WITH aged AS (
    SELECT id FROM public.messages
    WHERE sender_profile_id = v_actor_profile_id
      AND body LIKE 'Mensagem temporária de teste %'
      AND created_at > clock_timestamp() - interval '1 minute'
    ORDER BY created_at, id
    LIMIT 10
  )
  UPDATE public.messages m
  SET created_at = clock_timestamp() - interval '2 minutes'
  FROM aged WHERE m.id = aged.id;

  FOR i IN 1..10 LOOP
    PERFORM * FROM private.send_message_impl(
      v_conversation_id, 'Mensagem após expiração ' || i::text, gen_random_uuid()
    );
  END LOOP;

  SELECT count(*)::integer INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  IF v_message_count <> 30 THEN
    RAISE EXCEPTION 'Expected 30 messages after partial expiry and 10 new sends; found %.', v_message_count;
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, 'Nova 31a mensagem deve ser bloqueada', gen_random_uuid());
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> 'P0001' OR SQLERRM <> 'message_rate_limited' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'The rolling-window limit failed after partial expiry.'; END IF;

  -- A third account must not send to a conversation it does not participate in.
  SELECT p.user_id, s.id INTO v_other_user_id, v_other_session_id
  FROM public.people p
  JOIN auth.sessions s ON s.user_id = p.user_id
    AND (s.not_after IS NULL OR s.not_after > now())
  JOIN public.account_deletion_state state ON state.user_id = p.user_id AND state.status = 'active'
  WHERE p.id NOT IN (
    SELECT participant_one_id FROM public.conversations WHERE id = v_conversation_id
    UNION
    SELECT participant_two_id FROM public.conversations WHERE id = v_conversation_id
  )
  ORDER BY p.id LIMIT 1;

  IF v_other_user_id IS NOT NULL THEN
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_other_user_id, 'session_id', v_other_session_id)::text,
      true
    );
    v_rejected := false;
    BEGIN
      PERFORM * FROM private.send_message_impl(v_conversation_id, 'Tentativa de acesso cruzado', gen_random_uuid());
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate <> '42501' OR SQLERRM <> 'conversation_not_available' THEN RAISE; END IF;
      v_rejected := true;
    END;
    IF NOT v_rejected THEN RAISE EXCEPTION 'A non-participant sent a message to another conversation.'; END IF;
  END IF;

  RAISE NOTICE 'PASS: message validation, idempotency, sliding-window limit, partial expiry, and participant isolation.';
END;
$test$;

ROLLBACK;
