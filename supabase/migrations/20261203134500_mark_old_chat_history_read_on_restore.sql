create or replace function private.mark_conversation_history_read_impl(p_conversation_id uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_one bigint; v_two bigint; v_read_at timestamptz;
begin
  select participant_one_id, participant_two_id into v_one, v_two
  from public.conversations where id = p_conversation_id;
  if v_one is null or v_two is null then return; end if;
  select coalesce(max(m.created_at), c.created_at) into v_read_at
  from public.conversations c left join public.messages m on m.conversation_id = c.id
  where c.id = p_conversation_id group by c.created_at;
  insert into private.conversation_reads(conversation_id, reader_profile_id, last_read_at)
  values (p_conversation_id, v_one, v_read_at), (p_conversation_id, v_two, v_read_at)
  on conflict (conversation_id, reader_profile_id)
  do update set last_read_at = greatest(private.conversation_reads.last_read_at, excluded.last_read_at);
end;
$function$;

create or replace function public.unblock_profile(p_target_profile_id bigint)
returns void language plpgsql security definer set search_path to ''
as $function$
declare v_viewer_id bigint; v_one bigint; v_two bigint; v_restored_conversation_id uuid;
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

create or replace function private.sync_conversation_after_like_change()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_one bigint; v_two bigint; v_restored_conversation_id uuid;
begin
  if tg_op = 'INSERT' then
    v_one := least(new.from_id, new.to_id); v_two := greatest(new.from_id, new.to_id);
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0));
    if exists (select 1 from public.likes where from_id = new.to_id and to_id = new.from_id)
       and not exists (select 1 from public.blocks where (blocker_id = v_one and blocked_id = v_two) or (blocker_id = v_two and blocked_id = v_one))
       and not exists (select 1 from public.conversations where participant_one_id = v_one and participant_two_id = v_two and status = 'active') then
      update public.conversations set status = 'active', ended_at = null, ended_reason = null
      where id = (
        select id from public.conversations
        where participant_one_id = v_one and participant_two_id = v_two and status = 'ended' and ended_reason = 'unmatched'
        order by ended_at desc nulls last, created_at desc limit 1 for update
      ) returning id into v_restored_conversation_id;
      if v_restored_conversation_id is not null then
        perform private.mark_conversation_history_read_impl(v_restored_conversation_id);
      else
        insert into public.conversations (participant_one_id, participant_two_id)
        values (v_one, v_two)
        on conflict (participant_one_id, participant_two_id) where status = 'active' do nothing;
      end if;
    end if;
    return new;
  end if;
  v_one := least(old.from_id, old.to_id); v_two := greatest(old.from_id, old.to_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0));
  update public.conversations c set status = 'ended', ended_at = clock_timestamp(), ended_reason = 'unmatched'
  where c.participant_one_id = v_one and c.participant_two_id = v_two and c.status = 'active'
    and not (
      exists (select 1 from public.likes l where l.from_id = v_one and l.to_id = v_two)
      and exists (select 1 from public.likes l where l.from_id = v_two and l.to_id = v_one)
    );
  return old;
end;
$function$;
