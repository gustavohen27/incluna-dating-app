create table if not exists private.message_send_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null default clock_timestamp(),
  message_count integer not null default 0 check (message_count between 0 and 31)
);
alter table private.message_send_rate_limits enable row level security;
comment on table private.message_send_rate_limits is
  'Atomic per-account rolling one-minute text-message limit. Private and writable only through the send-message RPC.';

create or replace function private.send_message_impl(p_conversation_id uuid, p_body text)
returns table (id bigint, conversation_id uuid, sender_profile_id bigint, body text, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_conversation public.conversations%rowtype;
  v_sender_profile_id bigint;
  v_body text;
  v_message_count integer;
begin
  if auth.uid() is null
     or not private.account_can_write_impl()
     or not private.session_is_active_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  v_body := btrim(coalesce(p_body, ''));
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception 'invalid_message_body' using errcode = '22023';
  end if;

  select c.* into v_conversation
  from public.conversations c
  where c.id = p_conversation_id
  for update;

  if not found or not private.can_access_conversation_impl(p_conversation_id) then
    raise exception 'conversation_not_available' using errcode = '42501';
  end if;

  select p.id into v_sender_profile_id
  from public.people p
  where p.user_id = auth.uid();

  insert into private.message_send_rate_limits (user_id, window_started_at, message_count)
  values (auth.uid(), clock_timestamp(), 1)
  on conflict (user_id) do update
    set window_started_at = case
          when private.message_send_rate_limits.window_started_at <= clock_timestamp() - interval '1 minute'
            then clock_timestamp()
          else private.message_send_rate_limits.window_started_at
        end,
        message_count = case
          when private.message_send_rate_limits.window_started_at <= clock_timestamp() - interval '1 minute'
            then 1
          else private.message_send_rate_limits.message_count + 1
        end
  returning message_count into v_message_count;

  if v_message_count > 30 then
    raise exception 'message_rate_limited' using errcode = 'P0001';
  end if;

  return query
  insert into public.messages (conversation_id, sender_profile_id, body)
  values (p_conversation_id, v_sender_profile_id, v_body)
  returning public.messages.id, public.messages.conversation_id,
            public.messages.sender_profile_id, public.messages.body, public.messages.created_at;
end;
$function$;

revoke all on function private.send_message_impl(uuid, text) from public, anon, authenticated;
grant execute on function private.send_message_impl(uuid, text) to authenticated;
