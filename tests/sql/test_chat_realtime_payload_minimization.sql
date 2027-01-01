-- Verify that chat broadcasts contain notification metadata only.
do $test$
declare
  v_definition text := pg_get_functiondef('private.update_conversation_last_message()'::regprocedure);
begin
  if position('new.body' in lower(v_definition)) > 0
     or position('client_request_id' in lower(v_definition)) > 0
     or position('to_jsonb(new)' in lower(v_definition)) > 0 then
    raise exception 'Chat Realtime trigger exposes message contents or internal idempotency data';
  end if;

  if position('new.conversation_id' in lower(v_definition)) = 0
     or position('new.sender_profile_id' in lower(v_definition)) = 0 then
    raise exception 'Chat Realtime notice is missing required routing metadata';
  end if;

  if has_function_privilege('authenticated', 'private.update_conversation_last_message()', 'EXECUTE')
     or has_function_privilege('anon', 'private.update_conversation_last_message()', 'EXECUTE') then
    raise exception 'Client roles must not be able to execute the internal trigger function';
  end if;
end;
$test$;
