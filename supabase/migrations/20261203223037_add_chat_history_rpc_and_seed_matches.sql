-- Seed active conversations for existing mutual likes and expose history only through a guarded RPC.
insert into public.conversations (participant_one_id, participant_two_id)
select least(l.from_id, l.to_id), greatest(l.from_id, l.to_id)
from public.likes l
join public.likes reciprocal on reciprocal.from_id = l.to_id and reciprocal.to_id = l.from_id
where l.from_id < l.to_id
  and not exists (select 1 from public.blocks b where
    (b.blocker_id = l.from_id and b.blocked_id = l.to_id)
    or (b.blocker_id = l.to_id and b.blocked_id = l.from_id))
on conflict (participant_one_id, participant_two_id) where status = 'active' do nothing;

revoke select on public.conversations from authenticated;
revoke select on public.messages from authenticated;

create or replace function private.list_conversation_messages_impl(p_conversation_id uuid, p_before timestamptz default null, p_limit integer default 50)
returns table (id bigint, conversation_id uuid, sender_profile_id bigint, body text, created_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $function$
declare v_limit integer := greatest(1, least(coalesce(p_limit, 50), 50));
begin
  if not private.can_access_conversation_impl(p_conversation_id) then
    raise exception 'conversation_not_available' using errcode = '42501';
  end if;
  return query
  select m.id, m.conversation_id, m.sender_profile_id, m.body, m.created_at
  from public.messages m
  where m.conversation_id = p_conversation_id and (p_before is null or m.created_at < p_before)
  order by m.created_at desc, m.id desc limit v_limit;
end;
$function$;
revoke all on function private.list_conversation_messages_impl(uuid, timestamptz, integer) from public, anon, authenticated;
grant execute on function private.list_conversation_messages_impl(uuid, timestamptz, integer) to authenticated;

create or replace function public.list_conversation_messages(p_conversation_id uuid, p_before timestamptz default null, p_limit integer default 50)
returns table (id bigint, conversation_id uuid, sender_profile_id bigint, body text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $function$ select * from private.list_conversation_messages_impl(p_conversation_id, p_before, p_limit); $function$;
revoke all on function public.list_conversation_messages(uuid, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.list_conversation_messages(uuid, timestamptz, integer) to authenticated;
notify pgrst, 'reload schema';
