-- Relationship list RPCs, safe unblock restoration, and reuse of unmatched chat history.

create or replace function private.list_my_sent_likes_impl()
returns table(profile_id bigint, public_data jsonb)
language sql stable security definer set search_path to ''
as $function$
  select candidate.profile_id, candidate.public_data
  from public.people viewer
  join public.likes sent on sent.from_id = viewer.id
  join private.discover_profiles_impl() candidate on candidate.profile_id = sent.to_id
  where viewer.user_id = auth.uid()
    and private.account_can_write_impl()
    and not exists (
      select 1 from public.likes reciprocal
      where reciprocal.from_id = sent.to_id and reciprocal.to_id = viewer.id
    )
  order by lower(coalesce(candidate.public_data->>'Name', '')), candidate.profile_id;
$function$;

create or replace function public.list_my_sent_likes()
returns table(profile_id bigint, public_data jsonb)
language sql stable security definer set search_path to ''
as $function$
  select * from private.list_my_sent_likes_impl();
$function$;

create or replace function private.list_my_blocked_profiles_impl()
returns table(profile_id bigint, public_data jsonb, blocked_at timestamptz)
language sql stable security definer set search_path to ''
as $function$
  select target.id,
    coalesce((
      select jsonb_object_agg(field_map.label, target.data -> field_map.label)
      from (values
        ('Name', 'basics.display_name'),
        ('Age', 'basics.age'),
        ('City', 'basics.city')
      ) as field_map(label, field_id)
      where target.data ? field_map.label
        and target.visibility ->> field_map.field_id = 'public'
    ), '{}'::jsonb),
    b.created_at
  from public.people viewer
  join public.blocks b on b.blocker_id = viewer.id
  join public.people target on target.id = b.blocked_id
  where viewer.user_id = auth.uid()
    and private.account_can_write_impl()
  order by b.created_at desc, target.id;
$function$;

create or replace function public.list_my_blocked_profiles()
returns table(profile_id bigint, public_data jsonb, blocked_at timestamptz)
language sql stable security definer set search_path to ''
as $function$
  select * from private.list_my_blocked_profiles_impl();
$function$;

create or replace function public.unblock_profile(p_target_profile_id bigint)
returns void
language plpgsql security definer set search_path to ''
as $function$
declare
  v_viewer_id bigint;
  v_one bigint;
  v_two bigint;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  select id into v_viewer_id from public.people where user_id = auth.uid() for update;
  if v_viewer_id is null or p_target_profile_id is null
     or p_target_profile_id = v_viewer_id
     or not exists (select 1 from public.people where id = p_target_profile_id) then
    raise exception 'profile_not_available' using errcode = '42501';
  end if;

  v_one := least(v_viewer_id, p_target_profile_id);
  v_two := greatest(v_viewer_id, p_target_profile_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0));

  delete from public.blocks where blocker_id = v_viewer_id and blocked_id = p_target_profile_id;
  if exists (select 1 from public.blocks where blocker_id = p_target_profile_id and blocked_id = v_viewer_id) then
    return;
  end if;

  if exists (select 1 from public.likes where from_id = v_one and to_id = v_two)
     and exists (select 1 from public.likes where from_id = v_two and to_id = v_one)
     and not exists (select 1 from public.blocks where blocker_id in (v_one, v_two) and blocked_id in (v_one, v_two)) then
    if not exists (select 1 from public.conversations where participant_one_id = v_one and participant_two_id = v_two and status = 'active') then
      update public.conversations
      set status = 'active', ended_at = null, ended_reason = null
      where id = (
        select id from public.conversations
        where participant_one_id = v_one and participant_two_id = v_two
          and status = 'ended' and ended_reason = 'blocked'
        order by ended_at desc nulls last, created_at desc
        limit 1 for update
      );
    end if;
  end if;
end;
$function$;

create or replace function private.sync_conversation_after_like_change()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  v_one bigint;
  v_two bigint;
begin
  if tg_op = 'INSERT' then
    v_one := least(new.from_id, new.to_id);
    v_two := greatest(new.from_id, new.to_id);
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0));

    if exists (select 1 from public.likes where from_id = new.to_id and to_id = new.from_id)
       and not exists (select 1 from public.blocks where (blocker_id = v_one and blocked_id = v_two) or (blocker_id = v_two and blocked_id = v_one))
       and not exists (select 1 from public.conversations where participant_one_id = v_one and participant_two_id = v_two and status = 'active') then
      update public.conversations
      set status = 'active', ended_at = null, ended_reason = null
      where id = (
        select id from public.conversations
        where participant_one_id = v_one and participant_two_id = v_two
          and status = 'ended' and ended_reason = 'unmatched'
        order by ended_at desc nulls last, created_at desc
        limit 1 for update
      );
      if not exists (select 1 from public.conversations where participant_one_id = v_one and participant_two_id = v_two and status = 'active') then
        insert into public.conversations (participant_one_id, participant_two_id)
        values (v_one, v_two)
        on conflict (participant_one_id, participant_two_id) where status = 'active' do nothing;
      end if;
    end if;
    return new;
  end if;

  v_one := least(old.from_id, old.to_id);
  v_two := greatest(old.from_id, old.to_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0));
  update public.conversations c
  set status = 'ended', ended_at = clock_timestamp(), ended_reason = 'unmatched'
  where c.participant_one_id = v_one and c.participant_two_id = v_two
    and c.status = 'active'
    and not (
      exists (select 1 from public.likes l where l.from_id = v_one and l.to_id = v_two)
      and exists (select 1 from public.likes l where l.from_id = v_two and l.to_id = v_one)
    );
  return old;
end;
$function$;

revoke all on function public.list_my_sent_likes() from public, anon;
revoke all on function public.list_my_blocked_profiles() from public, anon;
revoke all on function public.unblock_profile(bigint) from public, anon;
grant execute on function public.list_my_sent_likes() to authenticated;
grant execute on function public.list_my_blocked_profiles() to authenticated;
grant execute on function public.unblock_profile(bigint) to authenticated;
