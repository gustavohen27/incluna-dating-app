-- Verify that chat broadcasts expose only the fields required by the UI.
do $test$
declare
  v_definition text := pg_get_functiondef('private.update_conversation_last_message()'::regprocedure);
  v_acl aclitem[];
begin
  if position('to_jsonb(new)' in lower(v_definition)) > 0
     or position('client_request_id' in lower(v_definition)) > 0 then
    raise exception 'Chat Realtime trigger exposes the full message row or idempotency key';
  end if;

  if position('new.id' in lower(v_definition)) = 0
     or position('new.conversation_id' in lower(v_definition)) = 0
     or position('new.sender_profile_id' in lower(v_definition)) = 0
     or position('new.body' in lower(v_definition)) = 0
     or position('new.created_at' in lower(v_definition)) = 0 then
    raise exception 'Chat Realtime trigger is missing a UI-required field';
  end if;

  if has_function_privilege('authenticated', 'private.update_conversation_last_message()', 'EXECUTE')
     or has_function_privilege('anon', 'private.update_conversation_last_message()', 'EXECUTE') then
    raise exception 'Client roles must not be able to execute the internal trigger function';
  end if;
end;
$test$;
