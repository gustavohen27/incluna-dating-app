create or replace function private.broadcast_conversation_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_event text;
  v_payload jsonb;
begin
  if tg_op = 'INSERT' then
    v_event := 'conversation_started';
  elsif old.status = 'active' and new.status = 'ended' then
    v_event := 'conversation_ended';
  else
    return new;
  end if;

  v_payload := jsonb_build_object(
    'conversation_id', new.id,
    'reason', new.ended_reason
  );

  perform realtime.send(v_payload, v_event, 'inbox:' || new.participant_one_id::text, true);
  perform realtime.send(v_payload, v_event, 'inbox:' || new.participant_two_id::text, true);
  return new;
end;
$function$;

revoke all on function private.broadcast_conversation_lifecycle() from public, anon, authenticated;
drop trigger if exists broadcast_conversation_lifecycle on public.conversations;
create trigger broadcast_conversation_lifecycle
after insert or update on public.conversations
for each row execute function private.broadcast_conversation_lifecycle();
