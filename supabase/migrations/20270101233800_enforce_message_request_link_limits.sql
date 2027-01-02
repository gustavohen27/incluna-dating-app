-- Apply the same server-side link restrictions to first-message requests.
-- This patches the already-installed request RPCs without rewriting unrelated logic.
do $migration$
declare
  v_definition text;
  v_original text;
begin
  select pg_get_functiondef('private.create_message_request_impl(bigint,text)'::regprocedure)
    into v_definition;
  v_original := v_definition;

  v_definition := replace(
    v_definition,
    '  v_body text;' || E'\n',
    '  v_body text;' || E'\n' || '  v_link_count integer;' || E'\n'
  );
  v_definition := replace(
    v_definition,
    $old$  if char_length(v_body) < 1 or char_length(v_body) > 4000
     or translate(v_body, E'\t\n\r', '') ~ '[[:cntrl:]]' then
    raise exception 'Invalid message body' using errcode = '22023';
  end if;$old$,
    $new$  if p_body is null or octet_length(p_body) > 16000
     or char_length(v_body) < 1 or char_length(v_body) > 4000
     or translate(v_body, E'\t\n\r', '') ~ '[[:cntrl:]]' then
    raise exception 'Invalid message body' using errcode = '22023';
  end if;

  if v_body ~* '(^|[[:space:]])(javascript|data|vbscript|file|ftp):' then
    raise exception 'unsupported_message_link' using errcode = '22023';
  end if;

  select count(*) into v_link_count
  from regexp_matches(v_body, '(?i)https?://[^[:space:]<>]+', 'g');
  if v_link_count > 3 then
    raise exception 'too_many_message_links' using errcode = '22023';
  end if;

  if exists (
    select 1
    from regexp_matches(v_body, '(?i)https?://[^[:space:]<>]+', 'g') as link(parts)
    where octet_length(link.parts[1]) > 2048
       or link.parts[1] ~* '^https?://[^/?#@]+@'
  ) then
    raise exception 'invalid_message_link' using errcode = '22023';
  end if;$new$
  );

  if v_definition = v_original
     or position('v_link_count integer' in v_definition) = 0
     or position('too_many_message_links' in v_definition) = 0
     or position('unsupported_message_link' in v_definition) = 0
     or position('invalid_message_link' in v_definition) = 0 then
    raise exception 'Could not add link validation to message request creation';
  end if;
  execute v_definition;

  select pg_get_functiondef('private.respond_to_message_request_impl(uuid,boolean)'::regprocedure)
    into v_definition;
  v_original := v_definition;

  v_definition := replace(
    v_definition,
    '  v_conversation uuid;' || E'\n',
    '  v_conversation uuid;' || E'\n' ||
    '  v_body text;' || E'\n' ||
    '  v_link_count integer;' || E'\n'
  );
  v_definition := replace(
    v_definition,
    $old$  insert into public.conversations(participant_one_id, participant_two_id)$old$,
    $new$  v_body := regexp_replace(coalesce(v_request.initial_message, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if v_request.initial_message is null or octet_length(v_request.initial_message) > 16000
     or char_length(v_body) < 1 or char_length(v_body) > 4000
     or translate(v_body, E'\t\n\r', '') ~ '[[:cntrl:]]' then
    raise exception 'Invalid message body' using errcode = '22023';
  end if;

  if v_body ~* '(^|[[:space:]])(javascript|data|vbscript|file|ftp):' then
    raise exception 'unsupported_message_link' using errcode = '22023';
  end if;

  select count(*) into v_link_count
  from regexp_matches(v_body, '(?i)https?://[^[:space:]<>]+', 'g');
  if v_link_count > 3 then
    raise exception 'too_many_message_links' using errcode = '22023';
  end if;

  if exists (
    select 1
    from regexp_matches(v_body, '(?i)https?://[^[:space:]<>]+', 'g') as link(parts)
    where octet_length(link.parts[1]) > 2048
       or link.parts[1] ~* '^https?://[^/?#@]+@'
  ) then
    raise exception 'invalid_message_link' using errcode = '22023';
  end if;

  insert into public.conversations(participant_one_id, participant_two_id)$new$
  );

  if v_definition = v_original
     or position('v_link_count integer' in v_definition) = 0
     or position('too_many_message_links' in v_definition) = 0
     or position('unsupported_message_link' in v_definition) = 0
     or position('invalid_message_link' in v_definition) = 0 then
    raise exception 'Could not add link validation to message request acceptance';
  end if;
  execute v_definition;
end;
$migration$;
