-- Accepted first-contact requests remain visible in the Requests inbox.
-- Their conversation is available there, while declined requests remain archived
-- in the database and are omitted from both users' active inboxes.
drop function if exists public.list_my_message_requests();
drop function if exists private.list_my_message_requests_impl();

create function private.list_my_message_requests_impl()
returns table(
  request_id uuid,
  other_profile_id bigint,
  other_public_data jsonb,
  initial_message text,
  created_at timestamptz,
  direction text,
  status text,
  conversation_id uuid
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    r.id,
    other.id,
    jsonb_strip_nulls(jsonb_build_object(
      'Name', case when other.visibility ->> 'basics.display_name' = 'public' then other.data -> 'Name' end,
      'Age', case when other.visibility ->> 'basics.age' = 'public' then other.data -> 'Age' end
    )),
    r.initial_message,
    r.created_at,
    case when r.recipient_profile_id = viewer.id then 'incoming' else 'outgoing' end,
    r.status,
    conversation.id
  from public.people viewer
  join public.message_requests r
    on viewer.id = r.recipient_profile_id or viewer.id = r.sender_profile_id
  join public.people other
    on other.id = case when viewer.id = r.recipient_profile_id then r.sender_profile_id else r.recipient_profile_id end
  join public.account_deletion_state other_state
    on other_state.user_id = other.user_id and other_state.status = 'active'
  left join public.conversations conversation
    on conversation.status = 'active'
    and conversation.participant_one_id = least(r.sender_profile_id, r.recipient_profile_id)
    and conversation.participant_two_id = greatest(r.sender_profile_id, r.recipient_profile_id)
  where viewer.user_id = auth.uid()
    and (r.status in ('pending', 'accepted') or (r.status = 'declined' and r.sender_profile_id = viewer.id))
    and (r.status <> 'accepted' or conversation.id is not null)
    and private.session_is_active_impl()
    and public.account_can_write()
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = viewer.id and b.blocked_id = other.id)
         or (b.blocker_id = other.id and b.blocked_id = viewer.id)
    )
  order by r.created_at desc;
$function$;
revoke all on function private.list_my_message_requests_impl() from public, anon, authenticated;
grant execute on function private.list_my_message_requests_impl() to authenticated;

create function public.list_my_message_requests()
returns table(
  request_id uuid,
  other_profile_id bigint,
  other_public_data jsonb,
  initial_message text,
  created_at timestamptz,
  direction text,
  status text,
  conversation_id uuid
)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from private.list_my_message_requests_impl();
$function$;
revoke all on function public.list_my_message_requests() from public, anon;
grant execute on function public.list_my_message_requests() to authenticated;

notify pgrst, 'reload schema';
