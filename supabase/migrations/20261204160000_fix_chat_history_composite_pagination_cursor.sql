-- Use a deterministic composite cursor so messages sharing created_at cannot be skipped.
drop function if exists public.list_conversation_messages(uuid, timestamptz, integer);
drop function if exists private.list_conversation_messages_impl(uuid, timestamptz, integer);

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
  created_at timestamptz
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
  select m.id, m.conversation_id, m.sender_profile_id, m.body, m.created_at
  from public.messages m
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
  created_at timestamptz
)
language sql
stable
security invoker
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
  from public, anon, authenticated;
grant execute on function public.list_conversation_messages(uuid, timestamptz, bigint, integer)
  to authenticated;

notify pgrst, 'reload schema';
