
create or replace function private.send_message_impl(
  p_conversation_id uuid,
  p_body text,
  p_client_request_id uuid
)
returns table(id bigint, conversation_id uuid, sender_profile_id bigint, body text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_conversation public.conversations%rowtype;
  v_sender_profile_id bigint;
  v_one bigint;
  v_two bigint;
  v_body text;
  v_message_count integer;
  v_link_count integer;
  v_existing public.messages%rowtype;
begin
  if auth.uid() is null
     or not private.account_can_write_impl()
     or not private.session_is_active_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if p_client_request_id is null or p_body is null or octet_length(p_body) > 16000 then
    raise exception 'invalid_message_body' using errcode = '22023';
  end if;

  v_body := regexp_replace(p_body, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if char_length(v_body) < 1 or char_length(v_body) > 4000
     or translate(v_body, chr(9) || chr(10) || chr(13), '') ~ '[[:cntrl:]]' then
    raise exception 'invalid_message_body' using errcode = '22023';
  end if;

  -- Links are plain text until the client safely renders http(s) URLs.
  -- Never accept active-content schemes or credential-bearing URL authorities.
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

  select p.id into v_sender_profile_id
  from public.people as p
  where p.user_id = auth.uid();

  if v_sender_profile_id is null then
    raise exception 'conversation_not_available' using errcode = '42501';
  end if;

  select c.participant_one_id, c.participant_two_id into v_one, v_two
  from public.conversations as c
  where c.id = p_conversation_id;

  if v_one is null or v_two is null or v_sender_profile_id not in (v_one, v_two) then
    raise exception 'conversation_not_available' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0));
  select c.* into v_conversation
  from public.conversations as c
  where c.id = p_conversation_id
  for update;

  if not found
     or v_conversation.participant_one_id is distinct from v_one
     or v_conversation.participant_two_id is distinct from v_two
     or v_conversation.status <> 'active'
     or not private.session_is_active_impl()
     or not exists (
       select 1 from public.account_deletion_state as state
       join public.people as p on p.user_id = state.user_id
       where p.id = v_sender_profile_id and state.status = 'active'
     )
     or not exists (
       select 1 from public.people as p
       join public.account_deletion_state as state on state.user_id = p.user_id and state.status = 'active'
       where p.id = v_one
     )
     or not exists (
       select 1 from public.people as p
       join public.account_deletion_state as state on state.user_id = p.user_id and state.status = 'active'
       where p.id = v_two
     )
     or not exists (select 1 from public.likes as l where l.from_id = v_one and l.to_id = v_two)
     or not exists (select 1 from public.likes as l where l.from_id = v_two and l.to_id = v_one)
     or exists (
       select 1 from public.blocks as b
       where (b.blocker_id = v_one and b.blocked_id = v_two)
          or (b.blocker_id = v_two and b.blocked_id = v_one)
     ) then
    raise exception 'conversation_not_available' using errcode = '42501';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text || ':' || p_client_request_id::text, 1));
  select m.* into v_existing
  from public.messages as m
  where m.sender_profile_id = v_sender_profile_id
    and m.client_request_id = p_client_request_id;

  if found then
    if v_existing.conversation_id is distinct from p_conversation_id
       or v_existing.body is distinct from v_body then
      raise exception 'idempotency_key_conflict' using errcode = '22023';
    end if;
    return query select v_existing.id, v_existing.conversation_id, v_existing.sender_profile_id, v_existing.body, v_existing.created_at;
    return;
  end if;

  insert into private.message_send_rate_limits (user_id, window_started_at, message_count)
  values (auth.uid(), clock_timestamp(), 1)
  on conflict (user_id) do update
    set window_started_at = case
          when private.message_send_rate_limits.window_started_at <= clock_timestamp() - interval '1 minute'
          then clock_timestamp() else private.message_send_rate_limits.window_started_at end,
        message_count = case
          when private.message_send_rate_limits.window_started_at <= clock_timestamp() - interval '1 minute'
          then 1 else private.message_send_rate_limits.message_count + 1 end
  returning message_count into v_message_count;

  if v_message_count > 30 then
    raise exception 'message_rate_limited' using errcode = 'P0001';
  end if;

  return query
  insert into public.messages (conversation_id, sender_profile_id, body, client_request_id)
  values (p_conversation_id, v_sender_profile_id, v_body, p_client_request_id)
  returning public.messages.id, public.messages.conversation_id, public.messages.sender_profile_id, public.messages.body, public.messages.created_at;
end;
$function$;

revoke all on function private.send_message_impl(uuid, text, uuid) from public, anon, authenticated;
grant execute on function private.send_message_impl(uuid, text, uuid) to postgres, service_role;
