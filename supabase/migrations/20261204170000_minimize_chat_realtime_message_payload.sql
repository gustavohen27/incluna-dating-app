-- Broadcast only the fields required by the chat UI.
-- In particular, never expose the internal client_request_id idempotency key.
create or replace function private.update_conversation_last_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_participant_one_id bigint;
  v_participant_two_id bigint;
  v_payload jsonb;
begin
  update public.conversations
  set last_message_at = new.created_at
  where id = new.conversation_id
  returning participant_one_id, participant_two_id
    into v_participant_one_id, v_participant_two_id;

  v_payload := jsonb_build_object(
    'record',
    jsonb_build_object(
      'id', new.id,
      'conversation_id', new.conversation_id,
      'sender_profile_id', new.sender_profile_id,
      'body', new.body,
      'created_at', new.created_at
    )
  );

  perform realtime.send(
    v_payload,
    'message',
    'inbox:' || v_participant_one_id::text,
    true
  );
  perform realtime.send(
    v_payload,
    'message',
    'inbox:' || v_participant_two_id::text,
    true
  );

  return new;
end;
$function$;

revoke all on function private.update_conversation_last_message()
  from public, anon, authenticated;
