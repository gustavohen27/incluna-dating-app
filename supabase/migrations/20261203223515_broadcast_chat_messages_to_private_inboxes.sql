create or replace function private.can_access_conversation_topic_impl(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_conversation_id uuid;
  v_profile_id bigint;
begin
  if p_topic is null then
    return false;
  end if;

  if p_topic ~ '^conversation:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    v_conversation_id := substring(p_topic from 14)::uuid;
    return private.can_access_conversation_impl(v_conversation_id);
  end if;

  if p_topic !~ '^inbox:[0-9]{1,19}$' then
    return false;
  end if;

  begin
    v_profile_id := substring(p_topic from 7)::bigint;
  exception
    when invalid_text_representation or numeric_value_out_of_range then
      return false;
  end;

  return private.account_can_write_impl()
    and private.session_is_active_impl()
    and exists (
      select 1
      from public.people p
      join public.account_deletion_state state
        on state.user_id = p.user_id
       and state.status = 'active'
      where p.id = v_profile_id
        and p.user_id = auth.uid()
    );
end;
$function$;

revoke all on function private.can_access_conversation_topic_impl(text) from public, anon, authenticated;
grant execute on function private.can_access_conversation_topic_impl(text) to authenticated;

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

  v_payload := jsonb_build_object('record', to_jsonb(new));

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

revoke all on function private.update_conversation_last_message() from public, anon, authenticated;
