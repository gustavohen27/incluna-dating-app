-- Run in the Supabase SQL Editor after applying the sliding-window chat rate-limit migration.
-- All inserted messages and rate-limit changes are rolled back at the end.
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
  v_inserted_count integer;
  v_request_id uuid;
  v_first_message_id bigint;
  v_replay_message_id bigint;
  v_test_started_at timestamptz := clock_timestamp();
  v_rate_count_before integer;
  v_send_definition text := pg_get_functiondef('private.send_message_impl(uuid,text,uuid)'::regprocedure);
  i integer;
BEGIN
  IF position('message_requests' in lower(v_send_definition)) = 0
     OR position($needle
    RAISE EXCEPTION 'Accepted message-request conversations must remain eligible to send messages.';
  END IF;

  IF position('chat-message-sliding-limit' in v_send_definition) = 0
     OR position($needle$interval '1 minute'$needle$ in lower(v_send_definition)) = 0 THEN
    RAISE EXCEPTION 'The sliding-window per-user rate limiter is missing.';
  END IF;

  IF to_regclass('private.message_send_rate_limits') IS NOT NULL THEN
    RAISE EXCEPTION 'The obsolete fixed-window rate-limit table should have been removed.';
  END IF;
  SELECT c.id, p.user_id, s.id, p.id
    INTO v_conversation_id, v_actor_user_id, v_actor_session_id, v_actor_profile_id
  FROM public.conversations c
  JOIN public.people p
    ON p.id = c.participant_one_id
  JOIN auth.sessions s
    ON s.user_id = p.user_id
   AND (s.not_after IS NULL OR s.not_after > now())
  JOIN public.account_deletion_state state
    ON state.user_id = p.user_id
   AND state.status = 'active'
  WHERE c.status = 'active'
  ORDER BY c.created_at
  LIMIT 1;

  IF v_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Test requires at least one active match with a currently valid session.';
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_actor_user_id, 'session_id', v_actor_session_id)::text,
    true
  );

  -- Directly exercise the privileged implementation: no frontend validation is involved.
  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, repeat(' ', 16000) || 'x', gen_random_uuid());
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '22023' OR SQLERRM <> 'invalid_message_body' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Raw payload larger than 16,000 bytes was accepted.';
  END IF;

  FOREACH i IN ARRAY ARRAY[1, 2, 3] LOOP
    v_rejected := false;
    BEGIN
      IF i = 1 THEN
        PERFORM * FROM private.send_message_impl(v_conversation_id, '   ', gen_random_uuid());
      ELSIF i = 2 THEN
        PERFORM * FROM private.send_message_impl(v_conversation_id, repeat('x', 4001), gen_random_uuid());
      ELSE
        PERFORM * FROM private.send_message_impl(v_conversation_id, 'invalid' || chr(1) || 'control', gen_random_uuid());
      END IF;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate <> '22023' OR SQLERRM <> 'invalid_message_body' THEN
        RAISE;
      END IF;
      v_rejected := true;
    END;
    IF NOT v_rejected THEN
      RAISE EXCEPTION 'Invalid message body case % was accepted.', i;
    END IF;
  END LOOP;

  -- Ordinary multiline text must remain accepted.
  v_request_id := gen_random_uuid();
  SELECT id INTO v_first_message_id
  FROM private.send_message_impl(v_conversation_id, 'Mensagem idempotente', v_request_id);
  SELECT count(*) INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  v_rate_count_before := v_message_count;
  SELECT id INTO v_replay_message_id
  FROM private.send_message_impl(v_conversation_id, 'Mensagem idempotente', v_request_id);
  IF v_first_message_id IS DISTINCT FROM v_replay_message_id THEN
    RAISE EXCEPTION 'Idempotent replay created a different message.';
  END IF;
  SELECT count(*) INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  IF v_rate_count_before IS DISTINCT FROM v_message_count THEN
    RAISE EXCEPTION 'Idempotent replay consumed an additional rate-limit slot.';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, 'Conteúdo diferente', v_request_id);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '22023' OR SQLERRM <> 'idempotency_key_conflict' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Reusing a request key with a different body was accepted.'; END IF;

  PERFORM * FROM private.send_message_impl(
    v_conversation_id,
    E'Linha um\nLinha dois\n\tLinha três',
    gen_random_uuid()
  );

  -- Age only messages created by this test so the sliding window starts empty.
  UPDATE public.messages
  SET created_at = clock_timestamp() - interval '2 minutes'
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at >= v_test_started_at;

  FOR i IN 1..30 LOOP
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Mensagem temporária de teste de limite ' || i::text,
      gen_random_uuid()
    );
  END LOOP;

  SELECT count(*)::integer
    INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';

  IF v_message_count <> 30 THEN
    RAISE EXCEPTION 'Expected exactly 30 accepted sends in the window; found %.', v_message_count;
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Esta 31ª mensagem deve ser bloqueada.',
      gen_random_uuid()
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> 'P0001' OR SQLERRM <> 'message_rate_limited' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'The 31st message in one minute was accepted.';
  END IF;

  -- Prove expired messages leave the sliding window even before a fixed minute boundary.
  WITH aged AS (
    SELECT id
    FROM public.messages
    WHERE sender_profile_id = v_actor_profile_id
      AND body LIKE 'Mensagem temporária de teste de limite %'
      AND created_at > clock_timestamp() - interval '1 minute'
    ORDER BY created_at, id
    LIMIT 10
  )
  UPDATE public.messages AS m
  SET created_at = clock_timestamp() - interval '2 minutes'
  FROM aged
  WHERE m.id = aged.id;

  FOR i IN 1..10 LOOP
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Mensagem após expiração parcial ' || i::text,
      gen_random_uuid()
    );
  END LOOP;

  SELECT count(*)::integer INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  IF v_message_count <> 30 THEN
    RAISE EXCEPTION 'Expected 30 messages after 10 older messages expired; found %.', v_message_count;
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'A 31ª mensagem da nova janela deve ser bloqueada.',
      gen_random_uuid()
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> 'P0001' OR SQLERRM <> 'message_rate_limited' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'The 31st message after partial window expiry was accepted.';
  END IF;

  -- Verify a third authenticated account cannot use another pair's conversation UUID.
  SELECT p.user_id, s.id
    INTO v_other_user_id, v_other_session_id
  FROM public.people p
  JOIN auth.sessions s
    ON s.user_id = p.user_id
   AND (s.not_after IS NULL OR s.not_after > now())
  JOIN public.account_deletion_state state
    ON state.user_id = p.user_id
   AND state.status = 'active'
  WHERE p.id NOT IN (
    SELECT c.participant_one_id FROM public.conversations c WHERE c.id = v_conversation_id
    UNION
    SELECT c.participant_two_id FROM public.conversations c WHERE c.id = v_conversation_id
  )
  ORDER BY p.id
  LIMIT 1;

  IF v_other_user_id IS NOT NULL THEN
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_other_user_id, 'session_id', v_other_session_id)::text,
      true
    );
    v_rejected := false;
    BEGIN
      PERFORM * FROM private.send_message_impl(
        v_conversation_id,
        'Tentativa de acesso cruzado.',
        gen_random_uuid()
      );
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate <> '42501' OR SQLERRM <> 'conversation_not_available' THEN
        RAISE;
      END IF;
      v_rejected := true;
    END;
    IF NOT v_rejected THEN
      RAISE EXCEPTION 'A non-participant was able to send to another conversation.';
    END IF;
  END IF;

  RAISE NOTICE 'PASS: payload validation, idempotent replay/conflict handling, multiline text, 30/minute limit, and non-participant isolation.';
END;
$test$;

ROLLBACK;
accepted'$needle$ in lower(v_send_definition)) = 0 THEN
    RAISE EXCEPTION 'Accepted message-request conversations must remain eligible to send messages.';
  END IF;

  IF position('chat-message-sliding-limit' in v_send_definition) = 0
     OR position("interval '1 minute'" in lower(v_send_definition)) = 0 THEN
    RAISE EXCEPTION 'The sliding-window per-user rate limiter is missing.';
  END IF;

  IF to_regclass('private.message_send_rate_limits') IS NOT NULL THEN
    RAISE EXCEPTION 'The obsolete fixed-window rate-limit table should have been removed.';
  END IF;
  SELECT c.id, p.user_id, s.id, p.id
    INTO v_conversation_id, v_actor_user_id, v_actor_session_id, v_actor_profile_id
  FROM public.conversations c
  JOIN public.people p
    ON p.id = c.participant_one_id
  JOIN auth.sessions s
    ON s.user_id = p.user_id
   AND (s.not_after IS NULL OR s.not_after > now())
  JOIN public.account_deletion_state state
    ON state.user_id = p.user_id
   AND state.status = 'active'
  WHERE c.status = 'active'
  ORDER BY c.created_at
  LIMIT 1;

  IF v_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Test requires at least one active match with a currently valid session.';
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_actor_user_id, 'session_id', v_actor_session_id)::text,
    true
  );

  -- Directly exercise the privileged implementation: no frontend validation is involved.
  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, repeat(' ', 16000) || 'x', gen_random_uuid());
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '22023' OR SQLERRM <> 'invalid_message_body' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Raw payload larger than 16,000 bytes was accepted.';
  END IF;

  FOREACH i IN ARRAY ARRAY[1, 2, 3] LOOP
    v_rejected := false;
    BEGIN
      IF i = 1 THEN
        PERFORM * FROM private.send_message_impl(v_conversation_id, '   ', gen_random_uuid());
      ELSIF i = 2 THEN
        PERFORM * FROM private.send_message_impl(v_conversation_id, repeat('x', 4001), gen_random_uuid());
      ELSE
        PERFORM * FROM private.send_message_impl(v_conversation_id, 'invalid' || chr(1) || 'control', gen_random_uuid());
      END IF;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate <> '22023' OR SQLERRM <> 'invalid_message_body' THEN
        RAISE;
      END IF;
      v_rejected := true;
    END;
    IF NOT v_rejected THEN
      RAISE EXCEPTION 'Invalid message body case % was accepted.', i;
    END IF;
  END LOOP;

  -- Ordinary multiline text must remain accepted.
  v_request_id := gen_random_uuid();
  SELECT id INTO v_first_message_id
  FROM private.send_message_impl(v_conversation_id, 'Mensagem idempotente', v_request_id);
  SELECT count(*) INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  v_rate_count_before := v_message_count;
  SELECT id INTO v_replay_message_id
  FROM private.send_message_impl(v_conversation_id, 'Mensagem idempotente', v_request_id);
  IF v_first_message_id IS DISTINCT FROM v_replay_message_id THEN
    RAISE EXCEPTION 'Idempotent replay created a different message.';
  END IF;
  SELECT count(*) INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  IF v_rate_count_before IS DISTINCT FROM v_message_count THEN
    RAISE EXCEPTION 'Idempotent replay consumed an additional rate-limit slot.';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, 'Conteúdo diferente', v_request_id);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '22023' OR SQLERRM <> 'idempotency_key_conflict' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Reusing a request key with a different body was accepted.'; END IF;

  PERFORM * FROM private.send_message_impl(
    v_conversation_id,
    E'Linha um\nLinha dois\n\tLinha três',
    gen_random_uuid()
  );

  -- Age only messages created by this test so the sliding window starts empty.
  UPDATE public.messages
  SET created_at = clock_timestamp() - interval '2 minutes'
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at >= v_test_started_at;

  FOR i IN 1..30 LOOP
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Mensagem temporária de teste de limite ' || i::text,
      gen_random_uuid()
    );
  END LOOP;

  SELECT count(*)::integer
    INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';

  IF v_message_count <> 30 THEN
    RAISE EXCEPTION 'Expected exactly 30 accepted sends in the window; found %.', v_message_count;
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Esta 31ª mensagem deve ser bloqueada.',
      gen_random_uuid()
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> 'P0001' OR SQLERRM <> 'message_rate_limited' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'The 31st message in one minute was accepted.';
  END IF;

  -- Prove expired messages leave the sliding window even before a fixed minute boundary.
  WITH aged AS (
    SELECT id
    FROM public.messages
    WHERE sender_profile_id = v_actor_profile_id
      AND body LIKE 'Mensagem temporária de teste de limite %'
      AND created_at > clock_timestamp() - interval '1 minute'
    ORDER BY created_at, id
    LIMIT 10
  )
  UPDATE public.messages AS m
  SET created_at = clock_timestamp() - interval '2 minutes'
  FROM aged
  WHERE m.id = aged.id;

  FOR i IN 1..10 LOOP
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Mensagem após expiração parcial ' || i::text,
      gen_random_uuid()
    );
  END LOOP;

  SELECT count(*)::integer INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  IF v_message_count <> 30 THEN
    RAISE EXCEPTION 'Expected 30 messages after 10 older messages expired; found %.', v_message_count;
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'A 31ª mensagem da nova janela deve ser bloqueada.',
      gen_random_uuid()
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> 'P0001' OR SQLERRM <> 'message_rate_limited' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'The 31st message after partial window expiry was accepted.';
  END IF;

  -- Verify a third authenticated account cannot use another pair's conversation UUID.
  SELECT p.user_id, s.id
    INTO v_other_user_id, v_other_session_id
  FROM public.people p
  JOIN auth.sessions s
    ON s.user_id = p.user_id
   AND (s.not_after IS NULL OR s.not_after > now())
  JOIN public.account_deletion_state state
    ON state.user_id = p.user_id
   AND state.status = 'active'
  WHERE p.id NOT IN (
    SELECT c.participant_one_id FROM public.conversations c WHERE c.id = v_conversation_id
    UNION
    SELECT c.participant_two_id FROM public.conversations c WHERE c.id = v_conversation_id
  )
  ORDER BY p.id
  LIMIT 1;

  IF v_other_user_id IS NOT NULL THEN
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_other_user_id, 'session_id', v_other_session_id)::text,
      true
    );
    v_rejected := false;
    BEGIN
      PERFORM * FROM private.send_message_impl(
        v_conversation_id,
        'Tentativa de acesso cruzado.',
        gen_random_uuid()
      );
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate <> '42501' OR SQLERRM <> 'conversation_not_available' THEN
        RAISE;
      END IF;
      v_rejected := true;
    END;
    IF NOT v_rejected THEN
      RAISE EXCEPTION 'A non-participant was able to send to another conversation.';
    END IF;
  END IF;

  RAISE NOTICE 'PASS: payload validation, idempotent replay/conflict handling, multiline text, 30/minute limit, and non-participant isolation.';
END;
$test$;

ROLLBACK;
accepted'$needle$ in lower(v_send_definition)) = 0 THEN
    RAISE EXCEPTION 'Accepted message-request conversations must remain eligible to send messages.';
  END IF;

  IF position('chat-message-sliding-limit' in v_send_definition) = 0
     OR position($needle$interval '1 minute'$needle$ in lower(v_send_definition)) = 0 THEN
    RAISE EXCEPTION 'The sliding-window per-user rate limiter is missing.';
  END IF;

  IF to_regclass('private.message_send_rate_limits') IS NOT NULL THEN
    RAISE EXCEPTION 'The obsolete fixed-window rate-limit table should have been removed.';
  END IF;
  SELECT c.id, p.user_id, s.id, p.id
    INTO v_conversation_id, v_actor_user_id, v_actor_session_id, v_actor_profile_id
  FROM public.conversations c
  JOIN public.people p
    ON p.id = c.participant_one_id
  JOIN auth.sessions s
    ON s.user_id = p.user_id
   AND (s.not_after IS NULL OR s.not_after > now())
  JOIN public.account_deletion_state state
    ON state.user_id = p.user_id
   AND state.status = 'active'
  WHERE c.status = 'active'
  ORDER BY c.created_at
  LIMIT 1;

  IF v_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Test requires at least one active match with a currently valid session.';
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_actor_user_id, 'session_id', v_actor_session_id)::text,
    true
  );

  -- Directly exercise the privileged implementation: no frontend validation is involved.
  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, repeat(' ', 16000) || 'x', gen_random_uuid());
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '22023' OR SQLERRM <> 'invalid_message_body' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Raw payload larger than 16,000 bytes was accepted.';
  END IF;

  FOREACH i IN ARRAY ARRAY[1, 2, 3] LOOP
    v_rejected := false;
    BEGIN
      IF i = 1 THEN
        PERFORM * FROM private.send_message_impl(v_conversation_id, '   ', gen_random_uuid());
      ELSIF i = 2 THEN
        PERFORM * FROM private.send_message_impl(v_conversation_id, repeat('x', 4001), gen_random_uuid());
      ELSE
        PERFORM * FROM private.send_message_impl(v_conversation_id, 'invalid' || chr(1) || 'control', gen_random_uuid());
      END IF;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate <> '22023' OR SQLERRM <> 'invalid_message_body' THEN
        RAISE;
      END IF;
      v_rejected := true;
    END;
    IF NOT v_rejected THEN
      RAISE EXCEPTION 'Invalid message body case % was accepted.', i;
    END IF;
  END LOOP;

  -- Ordinary multiline text must remain accepted.
  v_request_id := gen_random_uuid();
  SELECT id INTO v_first_message_id
  FROM private.send_message_impl(v_conversation_id, 'Mensagem idempotente', v_request_id);
  SELECT count(*) INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  v_rate_count_before := v_message_count;
  SELECT id INTO v_replay_message_id
  FROM private.send_message_impl(v_conversation_id, 'Mensagem idempotente', v_request_id);
  IF v_first_message_id IS DISTINCT FROM v_replay_message_id THEN
    RAISE EXCEPTION 'Idempotent replay created a different message.';
  END IF;
  SELECT count(*) INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  IF v_rate_count_before IS DISTINCT FROM v_message_count THEN
    RAISE EXCEPTION 'Idempotent replay consumed an additional rate-limit slot.';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, 'Conteúdo diferente', v_request_id);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '22023' OR SQLERRM <> 'idempotency_key_conflict' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Reusing a request key with a different body was accepted.'; END IF;

  PERFORM * FROM private.send_message_impl(
    v_conversation_id,
    E'Linha um\nLinha dois\n\tLinha três',
    gen_random_uuid()
  );

  -- Age only messages created by this test so the sliding window starts empty.
  UPDATE public.messages
  SET created_at = clock_timestamp() - interval '2 minutes'
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at >= v_test_started_at;

  FOR i IN 1..30 LOOP
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Mensagem temporária de teste de limite ' || i::text,
      gen_random_uuid()
    );
  END LOOP;

  SELECT count(*)::integer
    INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';

  IF v_message_count <> 30 THEN
    RAISE EXCEPTION 'Expected exactly 30 accepted sends in the window; found %.', v_message_count;
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Esta 31ª mensagem deve ser bloqueada.',
      gen_random_uuid()
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> 'P0001' OR SQLERRM <> 'message_rate_limited' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'The 31st message in one minute was accepted.';
  END IF;

  -- Prove expired messages leave the sliding window even before a fixed minute boundary.
  WITH aged AS (
    SELECT id
    FROM public.messages
    WHERE sender_profile_id = v_actor_profile_id
      AND body LIKE 'Mensagem temporária de teste de limite %'
      AND created_at > clock_timestamp() - interval '1 minute'
    ORDER BY created_at, id
    LIMIT 10
  )
  UPDATE public.messages AS m
  SET created_at = clock_timestamp() - interval '2 minutes'
  FROM aged
  WHERE m.id = aged.id;

  FOR i IN 1..10 LOOP
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Mensagem após expiração parcial ' || i::text,
      gen_random_uuid()
    );
  END LOOP;

  SELECT count(*)::integer INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  IF v_message_count <> 30 THEN
    RAISE EXCEPTION 'Expected 30 messages after 10 older messages expired; found %.', v_message_count;
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'A 31ª mensagem da nova janela deve ser bloqueada.',
      gen_random_uuid()
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> 'P0001' OR SQLERRM <> 'message_rate_limited' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'The 31st message after partial window expiry was accepted.';
  END IF;

  -- Verify a third authenticated account cannot use another pair's conversation UUID.
  SELECT p.user_id, s.id
    INTO v_other_user_id, v_other_session_id
  FROM public.people p
  JOIN auth.sessions s
    ON s.user_id = p.user_id
   AND (s.not_after IS NULL OR s.not_after > now())
  JOIN public.account_deletion_state state
    ON state.user_id = p.user_id
   AND state.status = 'active'
  WHERE p.id NOT IN (
    SELECT c.participant_one_id FROM public.conversations c WHERE c.id = v_conversation_id
    UNION
    SELECT c.participant_two_id FROM public.conversations c WHERE c.id = v_conversation_id
  )
  ORDER BY p.id
  LIMIT 1;

  IF v_other_user_id IS NOT NULL THEN
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_other_user_id, 'session_id', v_other_session_id)::text,
      true
    );
    v_rejected := false;
    BEGIN
      PERFORM * FROM private.send_message_impl(
        v_conversation_id,
        'Tentativa de acesso cruzado.',
        gen_random_uuid()
      );
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate <> '42501' OR SQLERRM <> 'conversation_not_available' THEN
        RAISE;
      END IF;
      v_rejected := true;
    END;
    IF NOT v_rejected THEN
      RAISE EXCEPTION 'A non-participant was able to send to another conversation.';
    END IF;
  END IF;

  RAISE NOTICE 'PASS: payload validation, idempotent replay/conflict handling, multiline text, 30/minute limit, and non-participant isolation.';
END;
$test$;

ROLLBACK;
accepted'$needle$ in lower(v_send_definition)) = 0 THEN
    RAISE EXCEPTION 'Accepted message-request conversations must remain eligible to send messages.';
  END IF;

  IF position('chat-message-sliding-limit' in v_send_definition) = 0
     OR position("interval '1 minute'" in lower(v_send_definition)) = 0 THEN
    RAISE EXCEPTION 'The sliding-window per-user rate limiter is missing.';
  END IF;

  IF to_regclass('private.message_send_rate_limits') IS NOT NULL THEN
    RAISE EXCEPTION 'The obsolete fixed-window rate-limit table should have been removed.';
  END IF;
  SELECT c.id, p.user_id, s.id, p.id
    INTO v_conversation_id, v_actor_user_id, v_actor_session_id, v_actor_profile_id
  FROM public.conversations c
  JOIN public.people p
    ON p.id = c.participant_one_id
  JOIN auth.sessions s
    ON s.user_id = p.user_id
   AND (s.not_after IS NULL OR s.not_after > now())
  JOIN public.account_deletion_state state
    ON state.user_id = p.user_id
   AND state.status = 'active'
  WHERE c.status = 'active'
  ORDER BY c.created_at
  LIMIT 1;

  IF v_conversation_id IS NULL THEN
    RAISE EXCEPTION 'Test requires at least one active match with a currently valid session.';
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_actor_user_id, 'session_id', v_actor_session_id)::text,
    true
  );

  -- Directly exercise the privileged implementation: no frontend validation is involved.
  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, repeat(' ', 16000) || 'x', gen_random_uuid());
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '22023' OR SQLERRM <> 'invalid_message_body' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Raw payload larger than 16,000 bytes was accepted.';
  END IF;

  FOREACH i IN ARRAY ARRAY[1, 2, 3] LOOP
    v_rejected := false;
    BEGIN
      IF i = 1 THEN
        PERFORM * FROM private.send_message_impl(v_conversation_id, '   ', gen_random_uuid());
      ELSIF i = 2 THEN
        PERFORM * FROM private.send_message_impl(v_conversation_id, repeat('x', 4001), gen_random_uuid());
      ELSE
        PERFORM * FROM private.send_message_impl(v_conversation_id, 'invalid' || chr(1) || 'control', gen_random_uuid());
      END IF;
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate <> '22023' OR SQLERRM <> 'invalid_message_body' THEN
        RAISE;
      END IF;
      v_rejected := true;
    END;
    IF NOT v_rejected THEN
      RAISE EXCEPTION 'Invalid message body case % was accepted.', i;
    END IF;
  END LOOP;

  -- Ordinary multiline text must remain accepted.
  v_request_id := gen_random_uuid();
  SELECT id INTO v_first_message_id
  FROM private.send_message_impl(v_conversation_id, 'Mensagem idempotente', v_request_id);
  SELECT count(*) INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  v_rate_count_before := v_message_count;
  SELECT id INTO v_replay_message_id
  FROM private.send_message_impl(v_conversation_id, 'Mensagem idempotente', v_request_id);
  IF v_first_message_id IS DISTINCT FROM v_replay_message_id THEN
    RAISE EXCEPTION 'Idempotent replay created a different message.';
  END IF;
  SELECT count(*) INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  IF v_rate_count_before IS DISTINCT FROM v_message_count THEN
    RAISE EXCEPTION 'Idempotent replay consumed an additional rate-limit slot.';
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(v_conversation_id, 'Conteúdo diferente', v_request_id);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> '22023' OR SQLERRM <> 'idempotency_key_conflict' THEN RAISE; END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN RAISE EXCEPTION 'Reusing a request key with a different body was accepted.'; END IF;

  PERFORM * FROM private.send_message_impl(
    v_conversation_id,
    E'Linha um\nLinha dois\n\tLinha três',
    gen_random_uuid()
  );

  -- Age only messages created by this test so the sliding window starts empty.
  UPDATE public.messages
  SET created_at = clock_timestamp() - interval '2 minutes'
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at >= v_test_started_at;

  FOR i IN 1..30 LOOP
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Mensagem temporária de teste de limite ' || i::text,
      gen_random_uuid()
    );
  END LOOP;

  SELECT count(*)::integer
    INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';

  IF v_message_count <> 30 THEN
    RAISE EXCEPTION 'Expected exactly 30 accepted sends in the window; found %.', v_message_count;
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Esta 31ª mensagem deve ser bloqueada.',
      gen_random_uuid()
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> 'P0001' OR SQLERRM <> 'message_rate_limited' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'The 31st message in one minute was accepted.';
  END IF;

  -- Prove expired messages leave the sliding window even before a fixed minute boundary.
  WITH aged AS (
    SELECT id
    FROM public.messages
    WHERE sender_profile_id = v_actor_profile_id
      AND body LIKE 'Mensagem temporária de teste de limite %'
      AND created_at > clock_timestamp() - interval '1 minute'
    ORDER BY created_at, id
    LIMIT 10
  )
  UPDATE public.messages AS m
  SET created_at = clock_timestamp() - interval '2 minutes'
  FROM aged
  WHERE m.id = aged.id;

  FOR i IN 1..10 LOOP
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'Mensagem após expiração parcial ' || i::text,
      gen_random_uuid()
    );
  END LOOP;

  SELECT count(*)::integer INTO v_message_count
  FROM public.messages
  WHERE sender_profile_id = v_actor_profile_id
    AND created_at > clock_timestamp() - interval '1 minute';
  IF v_message_count <> 30 THEN
    RAISE EXCEPTION 'Expected 30 messages after 10 older messages expired; found %.', v_message_count;
  END IF;

  v_rejected := false;
  BEGIN
    PERFORM * FROM private.send_message_impl(
      v_conversation_id,
      'A 31ª mensagem da nova janela deve ser bloqueada.',
      gen_random_uuid()
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate <> 'P0001' OR SQLERRM <> 'message_rate_limited' THEN
      RAISE;
    END IF;
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'The 31st message after partial window expiry was accepted.';
  END IF;

  -- Verify a third authenticated account cannot use another pair's conversation UUID.
  SELECT p.user_id, s.id
    INTO v_other_user_id, v_other_session_id
  FROM public.people p
  JOIN auth.sessions s
    ON s.user_id = p.user_id
   AND (s.not_after IS NULL OR s.not_after > now())
  JOIN public.account_deletion_state state
    ON state.user_id = p.user_id
   AND state.status = 'active'
  WHERE p.id NOT IN (
    SELECT c.participant_one_id FROM public.conversations c WHERE c.id = v_conversation_id
    UNION
    SELECT c.participant_two_id FROM public.conversations c WHERE c.id = v_conversation_id
  )
  ORDER BY p.id
  LIMIT 1;

  IF v_other_user_id IS NOT NULL THEN
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', v_other_user_id, 'session_id', v_other_session_id)::text,
      true
    );
    v_rejected := false;
    BEGIN
      PERFORM * FROM private.send_message_impl(
        v_conversation_id,
        'Tentativa de acesso cruzado.',
        gen_random_uuid()
      );
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
      IF v_sqlstate <> '42501' OR SQLERRM <> 'conversation_not_available' THEN
        RAISE;
      END IF;
      v_rejected := true;
    END;
    IF NOT v_rejected THEN
      RAISE EXCEPTION 'A non-participant was able to send to another conversation.';
    END IF;
  END IF;

  RAISE NOTICE 'PASS: payload validation, idempotent replay/conflict handling, multiline text, 30/minute limit, and non-participant isolation.';
END;
$test$;

ROLLBACK;
