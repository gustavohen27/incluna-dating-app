create or replace function public.unblock_profile(p_target_profile_id bigint)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_viewer_id bigint; v_one bigint; v_two bigint; v_deleted integer; v_restored_conversation_id uuid;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  select id into v_viewer_id from public.people where user_id = auth.uid() for update;
  if v_viewer_id is null or p_target_profile_id is null or p_target_profile_id = v_viewer_id
     or not exists (select 1 from public.people where id = p_target_profile_id) then
    raise exception 'profile_not_available' using errcode = '42501';
  end if;
  v_one := least(v_viewer_id, p_target_profile_id);
  v_two := greatest(v_viewer_id, p_target_profile_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0));
  delete from public.blocks where blocker_id = v_viewer_id and blocked_id = p_target_profile_id;
  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then return; end if;
  if exists (select 1 from public.blocks where blocker_id = p_target_profile_id and blocked_id = v_viewer_id) then return; end if;
  if exists (select 1 from public.likes where from_id = v_one and to_id = v_two)
     and exists (select 1 from public.likes where from_id = v_two and to_id = v_one)
     and not exists (select 1 from public.blocks where (blocker_id = v_one and blocked_id = v_two) or (blocker_id = v_two and blocked_id = v_one)) then
    if not exists (select 1 from public.conversations where participant_one_id = v_one and participant_two_id = v_two and status = 'active') then
      update public.conversations set status = 'active', ended_at = null, ended_reason = null
      where id = (
        select id from public.conversations
        where participant_one_id = v_one and participant_two_id = v_two and status = 'ended' and ended_reason = 'blocked'
        order by ended_at desc nulls last, created_at desc limit 1 for update
      ) returning id into v_restored_conversation_id;
      if v_restored_conversation_id is not null then
        perform private.mark_conversation_history_read_impl(v_restored_conversation_id);
      end if;
    end if;
  end if;
end;
$function$;
