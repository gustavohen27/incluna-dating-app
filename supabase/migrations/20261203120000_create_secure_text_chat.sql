-- Secure, match-gated text chat. Historical conversations/messages are retained after unmatch.
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  participant_one_id bigint not null,
  participant_two_id bigint not null,
  status text not null default 'active' check (status in ('active', 'ended')),
  ended_reason text check (ended_reason in ('unmatched', 'blocked', 'account_deleted')),
  created_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  last_message_at timestamptz,
  constraint conversations_distinct_participants check (participant_one_id < participant_two_id),
  constraint conversations_status_timestamps check (
    (status = 'active' and ended_at is null and ended_reason is null)
    or (status = 'ended' and ended_at is not null and ended_reason is not null)
  )
);
comment on table public.conversations is 'One active conversation per mutual-like pair. Participant IDs intentionally have no people FK so moderation history survives account deletion.';
comment on column public.conversations.participant_one_id is 'Lower profile ID of the pair; retained as a tombstone after account deletion.';
comment on column public.conversations.participant_two_id is 'Higher profile ID of the pair; retained as a tombstone after account deletion.';

create unique index if not exists conversations_one_active_pair_idx on public.conversations (participant_one_id, participant_two_id) where status = 'active';
create index if not exists conversations_participant_one_recent_idx on public.conversations (participant_one_id, last_message_at desc nulls last) where status = 'active';
create index if not exists conversations_participant_two_recent_idx on public.conversations (participant_two_id, last_message_at desc nulls last) where status = 'active';

create table if not exists public.messages (
  id bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations(id) on delete restrict,
  sender_profile_id bigint not null,
  body text not null,
  created_at timestamptz not null default clock_timestamp(),
  constraint messages_body_length check (char_length(body) between 1 and 4000),
  constraint messages_body_trimmed check (body = btrim(body))
);
comment on table public.messages is 'Plain-text chat history. Rows are immutable to app clients and retained after a conversation ends.';
comment on column public.messages.sender_profile_id is 'Profile ID is intentionally not FK-constrained so messages remain attributable for moderation after account deletion.';
create index if not exists messages_conversation_created_idx on public.messages (conversation_id, created_at desc, id desc);
create index if not exists messages_sender_created_idx on public.messages (sender_profile_id, created_at desc);

create table if not exists private.conversation_reads (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  reader_profile_id bigint not null,
  last_read_at timestamptz not null default clock_timestamp(),
  primary key (conversation_id, reader_profile_id)
);
alter table private.conversation_reads enable row level security;
comment on table private.conversation_reads is 'Private per-participant read cursor. Accessible only through authorized chat RPCs.';

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

create or replace function private.can_access_conversation_impl(p_conversation_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $function$
  select p_conversation_id is not null
    and private.account_can_write_impl()
    and private.session_is_active_impl()
    and exists (
      select 1
      from public.conversations c
      join public.people viewer on viewer.user_id = auth.uid()
        and (viewer.id = c.participant_one_id or viewer.id = c.participant_two_id)
      join public.people other on other.id = case
        when viewer.id = c.participant_one_id then c.participant_two_id
        else c.participant_one_id end
      join public.account_deletion_state viewer_state on viewer_state.user_id = viewer.user_id and viewer_state.status = 'active'
      join public.account_deletion_state other_state on other_state.user_id = other.user_id and other_state.status = 'active'
      where c.id = p_conversation_id and c.status = 'active'
        and exists (select 1 from public.likes l where l.from_id = c.participant_one_id and l.to_id = c.participant_two_id)
        and exists (select 1 from public.likes l where l.from_id = c.participant_two_id and l.to_id = c.participant_one_id)
        and not exists (select 1 from public.blocks b where
          (b.blocker_id = c.participant_one_id and b.blocked_id = c.participant_two_id)
          or (b.blocker_id = c.participant_two_id and b.blocked_id = c.participant_one_id))
    );
$function$;
revoke all on function private.can_access_conversation_impl(uuid) from public, anon, authenticated;
grant execute on function private.can_access_conversation_impl(uuid) to authenticated;

create or replace function private.can_access_conversation_topic_impl(p_topic text)
returns boolean language plpgsql stable security definer set search_path = ''
as $function$
declare v_conversation_id uuid;
begin
  if p_topic is null or p_topic !~ '^conversation:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then return false; end if;
  v_conversation_id := substring(p_topic from 14)::uuid;
  return private.can_access_conversation_impl(v_conversation_id);
end;
$function$;
revoke all on function private.can_access_conversation_topic_impl(text) from public, anon, authenticated;
grant execute on function private.can_access_conversation_topic_impl(text) to authenticated;

create policy "chat participants can read active conversations" on public.conversations
for select to authenticated using (private.can_access_conversation_impl(id));
create policy "chat participants can read active messages" on public.messages
for select to authenticated using (private.can_access_conversation_impl(conversation_id));
revoke all on public.conversations from anon, authenticated;
revoke all on public.messages from anon, authenticated;
grant select on public.conversations to authenticated;
grant select on public.messages to authenticated;

create or replace function private.sync_conversation_after_like_change()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_one bigint; v_two bigint;
begin
  if tg_op = 'INSERT' then
    v_one := least(new.from_id, new.to_id); v_two := greatest(new.from_id, new.to_id);
    if exists (select 1 from public.likes reciprocal where reciprocal.from_id = new.to_id and reciprocal.to_id = new.from_id)
       and not exists (select 1 from public.blocks b where
         (b.blocker_id = v_one and b.blocked_id = v_two) or (b.blocker_id = v_two and b.blocked_id = v_one)) then
      insert into public.conversations (participant_one_id, participant_two_id)
      values (v_one, v_two)
      on conflict (participant_one_id, participant_two_id) where status = 'active' do nothing;
    end if;
    return new;
  end if;
  v_one := least(old.from_id, old.to_id); v_two := greatest(old.from_id, old.to_id);
  update public.conversations c set status = 'ended', ended_at = clock_timestamp(), ended_reason = 'unmatched'
  where c.participant_one_id = v_one and c.participant_two_id = v_two and c.status = 'active'
    and not (exists (select 1 from public.likes l where l.from_id = v_one and l.to_id = v_two)
      and exists (select 1 from public.likes l where l.from_id = v_two and l.to_id = v_one));
  return old;
end;
$function$;
revoke all on function private.sync_conversation_after_like_change() from public, anon, authenticated;
create trigger sync_conversation_after_like_change after insert or delete on public.likes
for each row execute function private.sync_conversation_after_like_change();

create or replace function private.end_conversations_after_block()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_one bigint := least(new.blocker_id, new.blocked_id); v_two bigint := greatest(new.blocker_id, new.blocked_id);
begin
  update public.conversations c set status = 'ended', ended_at = clock_timestamp(), ended_reason = 'blocked'
  where c.participant_one_id = v_one and c.participant_two_id = v_two and c.status = 'active';
  return new;
end;
$function$;
revoke all on function private.end_conversations_after_block() from public, anon, authenticated;
create trigger end_conversations_after_block after insert on public.blocks
for each row execute function private.end_conversations_after_block();

create or replace function private.end_conversations_after_profile_delete()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  update public.conversations c set status = 'ended', ended_at = clock_timestamp(), ended_reason = 'account_deleted'
  where c.status = 'active' and (c.participant_one_id = old.id or c.participant_two_id = old.id);
  return old;
end;
$function$;
revoke all on function private.end_conversations_after_profile_delete() from public, anon, authenticated;
create trigger end_conversations_after_profile_delete after delete on public.people
for each row execute function private.end_conversations_after_profile_delete();

create or replace function private.update_conversation_last_message()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id;
  perform realtime.broadcast_changes('conversation:' || new.conversation_id::text, 'message', 'INSERT', 'messages', 'public', new, null);
  return new;
end;
$function$;
revoke all on function private.update_conversation_last_message() from public, anon, authenticated;
create trigger update_conversation_last_message after insert on public.messages
for each row execute function private.update_conversation_last_message();

create or replace function private.list_my_conversations_impl()
returns table (conversation_id uuid, other_profile_id bigint, other_public_data jsonb, last_message_text text, last_message_at timestamptz, unread_count bigint)
language sql stable security definer set search_path = ''
as $function$
  with viewer as (select p.id as profile_id from public.people p where p.user_id = auth.uid())
  select c.id, other.id, coalesce(profile_data.public_data, '{}'::jsonb), latest.body,
    coalesce(latest.created_at, c.created_at), coalesce(unread.total, 0)::bigint
  from viewer
  join public.conversations c on c.participant_one_id = viewer.profile_id or c.participant_two_id = viewer.profile_id
  join public.people other on other.id = case when viewer.profile_id = c.participant_one_id then c.participant_two_id else c.participant_one_id end
  left join lateral (
    select jsonb_object_agg(field_map.label, other.data -> field_map.label) as public_data
    from (values ('Name','basics.display_name'),('Age','basics.age'),('City','basics.city')) as field_map(label,field_id)
    where other.data ? field_map.label and other.visibility ->> field_map.field_id = 'public'
  ) profile_data on true
  left join lateral (
    select m.body, m.created_at from public.messages m where m.conversation_id = c.id order by m.created_at desc, m.id desc limit 1
  ) latest on true
  left join private.conversation_reads read_state on read_state.conversation_id = c.id and read_state.reader_profile_id = viewer.profile_id
  left join lateral (
    select count(*) as total from public.messages m where m.conversation_id = c.id
      and m.sender_profile_id <> viewer.profile_id and m.created_at > coalesce(read_state.last_read_at, c.created_at)
  ) unread on true
  where c.status = 'active' and private.can_access_conversation_impl(c.id)
  order by coalesce(latest.created_at, c.created_at) desc, c.id;
$function$;
revoke all on function private.list_my_conversations_impl() from public, anon, authenticated;
grant execute on function private.list_my_conversations_impl() to authenticated;

create or replace function private.send_message_impl(p_conversation_id uuid, p_body text)
returns table (id bigint, conversation_id uuid, sender_profile_id bigint, body text, created_at timestamptz)
language plpgsql security definer set search_path = ''
as $function$
declare v_conversation public.conversations%rowtype; v_sender_profile_id bigint; v_body text;
begin
  if auth.uid() is null or not private.account_can_write_impl() or not private.session_is_active_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  v_body := btrim(coalesce(p_body, ''));
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then raise exception 'invalid_message_body' using errcode = '22023'; end if;
  select c.* into v_conversation from public.conversations c where c.id = p_conversation_id for update;
  if not found or not private.can_access_conversation_impl(p_conversation_id) then
    raise exception 'conversation_not_available' using errcode = '42501';
  end if;
  select p.id into v_sender_profile_id from public.people p where p.user_id = auth.uid();
  return query insert into public.messages (conversation_id, sender_profile_id, body)
    values (p_conversation_id, v_sender_profile_id, v_body)
    returning public.messages.id, public.messages.conversation_id, public.messages.sender_profile_id, public.messages.body, public.messages.created_at;
end;
$function$;
revoke all on function private.send_message_impl(uuid, text) from public, anon, authenticated;
grant execute on function private.send_message_impl(uuid, text) to authenticated;

create or replace function private.mark_conversation_read_impl(p_conversation_id uuid)
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_reader_profile_id bigint;
begin
  if not private.can_access_conversation_impl(p_conversation_id) then raise exception 'conversation_not_available' using errcode = '42501'; end if;
  select p.id into v_reader_profile_id from public.people p where p.user_id = auth.uid();
  insert into private.conversation_reads (conversation_id, reader_profile_id, last_read_at)
  values (p_conversation_id, v_reader_profile_id, clock_timestamp())
  on conflict (conversation_id, reader_profile_id) do update
    set last_read_at = greatest(private.conversation_reads.last_read_at, excluded.last_read_at);
end;
$function$;
revoke all on function private.mark_conversation_read_impl(uuid) from public, anon, authenticated;
grant execute on function private.mark_conversation_read_impl(uuid) to authenticated;

create or replace function public.list_my_conversations()
returns table (conversation_id uuid, other_profile_id bigint, other_public_data jsonb, last_message_text text, last_message_at timestamptz, unread_count bigint)
language sql stable security invoker set search_path = ''
as $function$ select * from private.list_my_conversations_impl(); $function$;

create or replace function public.send_message(p_conversation_id uuid, p_body text)
returns table (id bigint, conversation_id uuid, sender_profile_id bigint, body text, created_at timestamptz)
language sql security invoker set search_path = ''
as $function$ select * from private.send_message_impl(p_conversation_id, p_body); $function$;

create or replace function public.mark_conversation_read(p_conversation_id uuid)
returns void language sql security invoker set search_path = ''
as $function$ select private.mark_conversation_read_impl(p_conversation_id); $function$;

revoke all on function public.list_my_conversations() from public, anon, authenticated;
revoke all on function public.send_message(uuid, text) from public, anon, authenticated;
revoke all on function public.mark_conversation_read(uuid) from public, anon, authenticated;
grant execute on function public.list_my_conversations() to authenticated;
grant execute on function public.send_message(uuid, text) to authenticated;
grant execute on function public.mark_conversation_read(uuid) to authenticated;

create policy "chat participants can receive private broadcasts" on realtime.messages
for select to authenticated using (private.can_access_conversation_topic_impl(topic));
notify pgrst, 'reload schema';
