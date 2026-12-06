-- Sender-only soft deletion for chat messages.
-- The original body remains stored for moderation evidence and existing reports.
-- Chat RPCs expose only a tombstone after deletion; no client gets direct UPDATE access.

alter table public.messages
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by bigint;

do $constraint$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid = 'public.messages'::regclass
      and conname = 'messages_soft_delete_consistency'
  ) then
    alter table public.messages
      add constraint messages_soft_delete_consistency
      check (
        (deleted_at is null and deleted_by is null)
        or (deleted_at is not null and deleted_by = sender_profile_id)
      );
  end if;
end;
$constraint$;

-- Replace the history RPC because its return shape now includes deletion state.
drop function if exists public.list_conversation_messages(uuid, timestamptz, bigint, integer);
drop function if exists private.list_conversation_messages_impl(uuid, timestamptz, bigint, integer);

create function private.list_conversation_messages_impl(
  p_conversation_id uuid,
  p_before_created_at timestamptz default null,
  p_before_id bigint default null,
  p_limit integer default 50
)
returns table (
  id bigint,
  conversation_id uuid,
  sender_profile_id bigint,
  body text,
  created_at timestamptz,
  is_deleted boolean,
  deleted_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 50));
begin
  if not private.can_access_conversation_impl(p_conversation_id) then
    raise exception 'conversation_not_available' using errcode = '42501';
  end if;

  if (p_before_created_at is null) <> (p_before_id is null) then
    raise exception 'invalid_message_cursor' using errcode = '22023';
  end if;

  return query
  select
    m.id,
    m.conversation_id,
    m.sender_profile_id,
    case when m.deleted_at is null then m.body else ''::text end,
    m.created_at,
    m.deleted_at is not null,
    m.deleted_at
  from public.messages as m
  where m.conversation_id = p_conversation_id
    and (
      p_before_created_at is null
      or (m.created_at, m.id) < (p_before_created_at, p_before_id)
    )
  order by m.created_at desc, m.id desc
  limit v_limit;
end;
$function$;

revoke all on function private.list_conversation_messages_impl(uuid, timestamptz, bigint, integer)
  from public, anon, authenticated;
grant execute on function private.list_conversation_messages_impl(uuid, timestamptz, bigint, integer)
  to authenticated;

create function public.list_conversation_messages(
  p_conversation_id uuid,
  p_before_created_at timestamptz default null,
  p_before_id bigint default null,
  p_limit integer default 50
)
returns table (
  id bigint,
  conversation_id uuid,
  sender_profile_id bigint,
  body text,
  created_at timestamptz,
  is_deleted boolean,
  deleted_at timestamptz
)
language sql
stable
set search_path = ''
as $function$
  select *
  from private.list_conversation_messages_impl(
    p_conversation_id,
    p_before_created_at,
    p_before_id,
    p_limit
  );
$function$;

revoke all on function public.list_conversation_messages(uuid, timestamptz, bigint, integer)
  from public, anon;
grant execute on function public.list_conversation_messages(uuid, timestamptz, bigint, integer)
  to authenticated;

-- Keep the conversation preview consistent with the tombstone shown in history.
create or replace function private.list_my_conversations_impl()
returns table (
  conversation_id uuid,
  other_profile_id bigint,
  other_public_data jsonb,
  last_message_text text,
  last_message_at timestamptz,
  unread_count bigint
)
language sql
stable
security definer
set search_path = ''
as $function$
  with viewer as (
    select p.id as profile_id
    from public.people as p
    where p.user_id = auth.uid()
  )
  select
    c.id,
    other.id,
    coalesce(profile_data.public_data, '{}'::jsonb),
    latest.preview_text,
    coalesce(latest.created_at, c.created_at),
    coalesce(unread.total, 0)::bigint
  from viewer
  join public.conversations as c
    on c.participant_one_id = viewer.profile_id
    or c.participant_two_id = viewer.profile_id
  join public.people as other
    on other.id = case
      when viewer.profile_id = c.participant_one_id then c.participant_two_id
      else c.participant_one_id
    end
  left join lateral (
    select jsonb_object_agg(field_map.label, other.data -> field_map.label) as public_data
    from (values
      ('Name', 'basics.display_name'),
      ('Age', 'basics.age'),
      ('City', 'basics.city')
    ) as field_map(label, field_id)
    where other.data ? field_map.label
      and other.visibility ->> field_map.field_id = 'public'
  ) as profile_data on true
  left join lateral (
    select
      case when m.deleted_at is null then m.body else 'Message deleted' end as preview_text,
      m.created_at
    from public.messages as m
    where m.conversation_id = c.id
    order by m.created_at desc, m.id desc
    limit 1
  ) as latest on true
  left join private.conversation_reads as read_state
    on read_state.conversation_id = c.id
   and read_state.reader_profile_id = viewer.profile_id
  left join lateral (
    select count(*) as total
    from public.messages as m
    where m.conversation_id = c.id
      and m.sender_profile_id <> viewer.profile_id
      and m.deleted_at is null
      and m.created_at > coalesce(read_state.last_read_at, c.created_at)
  ) as unread on true
  where c.status = 'active'
    and private.can_access_conversation_impl(c.id)
  order by coalesce(latest.created_at, c.created_at) desc, c.id;
$function$;

revoke all on function private.list_my_conversations_impl()
  from public, anon, authenticated;
grant execute on function private.list_my_conversations_impl()
  to authenticated;

-- Only active participants with a valid session can delete their own message.
-- The stored body is deliberately NOT overwritten, including for reported messages.
create or replace function private.delete_chat_message_impl(p_message_id bigint)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_profile_id bigint;
  v_conversation_id uuid;
  v_sender_profile_id bigint;
  v_deleted_at timestamptz;
  v_one bigint;
  v_two bigint;
  v_conversation public.conversations%rowtype;
begin
  if auth.uid() is null
     or not private.account_can_write_impl()
     or not private.session_is_active_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if p_message_id is null or p_message_id <= 0 then
    raise exception 'invalid_message_id' using errcode = '22023';
  end if;

  select p.id
    into v_profile_id
  from public.people as p
  where p.user_id = auth.uid();

  if v_profile_id is null then
    raise exception 'message_not_available' using errcode = '42501';
  end if;

  select m.conversation_id, m.sender_profile_id
    into v_conversation_id, v_sender_profile_id
  from public.messages as m
  where m.id = p_message_id;

  if v_conversation_id is null then
    raise exception 'message_not_available' using errcode = 'P0002';
  end if;

  if v_sender_profile_id <> v_profile_id then
    raise exception 'message_not_owned' using errcode = '42501';
  end if;

  select c.participant_one_id, c.participant_two_id
    into v_one, v_two
  from public.conversations as c
  where c.id = v_conversation_id;

  if v_one is null or v_two is null
     or v_profile_id not in (v_one, v_two) then
    raise exception 'message_not_available' using errcode = '42501';
  end if;

  -- Match the lock order used by send_message and relationship mutations.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  select c.*
    into v_conversation
  from public.conversations as c
  where c.id = v_conversation_id
  for update;

  if not found
     or v_conversation.status <> 'active'
     or not private.can_access_conversation_impl(v_conversation_id)
     or not private.session_is_active_impl() then
    raise exception 'conversation_not_available' using errcode = '42501';
  end if;

  perform 1
  from public.messages as m
  where m.id = p_message_id
    and m.conversation_id = v_conversation_id
    and m.sender_profile_id = v_profile_id
  for update;

  if not found then
    raise exception 'message_not_available' using errcode = 'P0002';
  end if;

  select m.deleted_at
    into v_deleted_at
  from public.messages as m
  where m.id = p_message_id;

  if v_deleted_at is not null then
    return v_deleted_at;
  end if;

  v_deleted_at := pg_catalog.clock_timestamp();

  update public.messages as m
  set deleted_at = v_deleted_at,
      deleted_by = v_profile_id
  where m.id = p_message_id
    and m.deleted_at is null;

  if not found then
    select m.deleted_at into v_deleted_at
    from public.messages as m
    where m.id = p_message_id;
    return v_deleted_at;
  end if;

  perform realtime.send(
    pg_catalog.jsonb_build_object(
      'record',
      pg_catalog.jsonb_build_object(
        'id', p_message_id,
        'conversation_id', v_conversation_id,
        'deleted_at', v_deleted_at
      )
    ),
    'message_deleted',
    'inbox:' || v_one::text,
    true
  );

  perform realtime.send(
    pg_catalog.jsonb_build_object(
      'record',
      pg_catalog.jsonb_build_object(
        'id', p_message_id,
        'conversation_id', v_conversation_id,
        'deleted_at', v_deleted_at
      )
    ),
    'message_deleted',
    'inbox:' || v_two::text,
    true
  );

  return v_deleted_at;
end;
$function$;

revoke all on function private.delete_chat_message_impl(bigint)
  from public, anon, authenticated, service_role;
grant execute on function private.delete_chat_message_impl(bigint)
  to authenticated;

create or replace function public.delete_chat_message(p_message_id bigint)
returns timestamptz
language sql
security invoker
set search_path = ''
as $function$
  select private.delete_chat_message_impl(p_message_id);
$function$;

revoke all on function public.delete_chat_message(bigint)
  from public, anon;
grant execute on function public.delete_chat_message(bigint)
  to authenticated;

-- A message deleted before a report is submitted is no longer reportable in the UI.
-- Reports submitted earlier keep the original body in public.messages for evidence.
create or replace function public.submit_message_report(
  p_message_id bigint,
  p_reason text,
  p_details text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_reporter_id bigint;
  v_reported_id bigint;
  v_conversation_id uuid;
  v_report_id bigint;
  v_reason text;
  v_details text;
begin
  if auth.uid() is null
     or not private.account_can_write_impl()
     or not private.session_is_active_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  v_reason := pg_catalog.btrim(pg_catalog.coalesce(p_reason, ''));
  if v_reason not in (
    'spam', 'harassment', 'inappropriate_content',
    'fake_profile', 'underage', 'other'
  ) then
    raise exception 'invalid_report_reason' using errcode = '22023';
  end if;

  if p_message_id is null or p_message_id <= 0 then
    raise exception 'reported_message_required' using errcode = '22023';
  end if;

  if p_details is not null and pg_catalog.char_length(p_details) > 2000 then
    raise exception 'report_details_too_long' using errcode = '22001';
  end if;

  v_details := nullif(pg_catalog.btrim(p_details), '');
  if v_details is not null
     and pg_catalog.translate(v_details, pg_catalog.chr(9) || pg_catalog.chr(10) || pg_catalog.chr(13), '') ~ '[[:cntrl:]]' then
    raise exception 'invalid_report_details' using errcode = '22023';
  end if;

  select p.id
    into v_reporter_id
  from public.people as p
  where p.user_id = auth.uid()
  limit 1;

  if v_reporter_id is null
     or not exists (
       select 1
       from public.account_deletion_state as state
       join public.people as p on p.user_id = state.user_id
       where p.id = v_reporter_id
         and state.status = 'active'
     ) then
    raise exception 'reporter_profile_not_found' using errcode = '42501';
  end if;

  select m.sender_profile_id, m.conversation_id
    into v_reported_id, v_conversation_id
  from public.messages as m
  where m.id = p_message_id
    and m.deleted_at is null;

  if v_reported_id is null or v_conversation_id is null then
    raise exception 'reported_message_not_found' using errcode = 'P0002';
  end if;

  if v_reporter_id = v_reported_id then
    raise exception 'cannot_report_own_message' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.conversations as c
    where c.id = v_conversation_id
      and v_reporter_id in (c.participant_one_id, c.participant_two_id)
  ) then
    raise exception 'reported_message_not_available' using errcode = '42501';
  end if;

  insert into public.reports (
    reporter_id, reported_id, reason, details, message_id
  )
  values (
    v_reporter_id, v_reported_id, v_reason, v_details, p_message_id
  )
  returning id into v_report_id;

  return v_report_id;
end;
$function$;

revoke all on function public.submit_message_report(bigint, text, text)
  from public, anon;
grant execute on function public.submit_message_report(bigint, text, text)
  to authenticated;
