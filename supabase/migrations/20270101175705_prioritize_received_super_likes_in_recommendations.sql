-- Rank profiles that sent Super Likes ahead of ordinary recommendation candidates.
-- The count is aggregate, non-sensitive profile metadata used only for ordering and styling.
create or replace function private.list_recommendation_candidates_impl(p_limit integer default 100)
returns table(profile_id bigint, public_data jsonb)
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_viewer_id bigint;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'invalid_candidate_limit' using errcode = '22023';
  end if;

  select id into v_viewer_id
  from public.people
  where user_id = auth.uid();

  if v_viewer_id is null then return; end if;

  return query
  select
    d.profile_id,
    coalesce(d.public_data, '{}'::jsonb)
      || jsonb_build_object(
        'SuperLikeCount', coalesce(super_likes.received_count, 0),
        'SuperLikedYou', exists (
          select 1 from public.super_likes sent_to_viewer
          where sent_to_viewer.from_profile_id = d.profile_id
            and sent_to_viewer.to_profile_id = v_viewer_id
        )
      )
  from private.discover_profiles_impl() d
  left join lateral (
    select count(*)::integer as received_count
    from public.super_likes sl
    where sl.to_profile_id = d.profile_id
  ) super_likes on true
  where not exists (
      select 1 from public.likes l
      where l.from_id = v_viewer_id and l.to_id = d.profile_id
    )
    and not exists (
      select 1 from private.profile_passes pp
      where pp.passer_id = v_viewer_id and pp.passed_id = d.profile_id
    )
  order by
    exists (
      select 1 from public.super_likes sent_to_viewer
      where sent_to_viewer.from_profile_id = d.profile_id
        and sent_to_viewer.to_profile_id = v_viewer_id
    ) desc,
    coalesce(super_likes.received_count, 0) desc,
    pg_catalog.md5(d.profile_id::text || ':' || v_viewer_id::text)
  limit p_limit;
end;
$function$;

revoke all on function private.list_recommendation_candidates_impl(integer) from public, anon, authenticated;

create or replace function public.list_recommendation_candidates(p_limit integer default 100)
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security definer
set search_path to ''
as $function$
  select * from private.list_recommendation_candidates_impl(p_limit);
$function$;

revoke all on function public.list_recommendation_candidates(integer) from public, anon;
grant execute on function public.list_recommendation_candidates(integer) to authenticated;


-- Passing on a previously Super-Liked profile hides it from the active Super Likes
-- list without deleting the paid/ledger-backed Super Like record.
create or replace function private.list_my_super_likes_impl()
returns table(profile_id bigint, public_data jsonb, created_at timestamptz, remaining integer)
language sql
stable
security definer
set search_path = ''
as $function$
  select target.id,
    jsonb_strip_nulls(jsonb_build_object(
      'Name', case when target.visibility ->> 'basics.display_name' = 'public' then target.data -> 'Name' end,
      'Age', case when target.visibility ->> 'basics.age' = 'public' then target.data -> 'Age' end
    )),
    sent.created_at,
    coalesce(wallet.balance, 3)
  from public.people viewer
  join public.super_likes sent on sent.from_profile_id = viewer.id
  join public.people target on target.id = sent.to_profile_id
  join public.account_deletion_state target_state
    on target_state.user_id = target.user_id and target_state.status = 'active'
  left join public.super_like_wallets wallet on wallet.profile_id = viewer.id
  where viewer.user_id = auth.uid()
    and private.session_is_active_impl()
    and public.account_can_write()
    and not exists (
      select 1 from private.profile_passes passed
      where passed.passer_id = viewer.id and passed.passed_id = target.id
    )
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = viewer.id and b.blocked_id = target.id)
         or (b.blocker_id = target.id and b.blocked_id = viewer.id)
    )
  order by sent.created_at desc;
$function$;
revoke all on function private.list_my_super_likes_impl() from public, anon, authenticated;
grant execute on function private.list_my_super_likes_impl() to authenticated;


-- Mark incoming likes that are also Super Likes and sort them ahead of ordinary likes.
create or replace function private.list_incoming_likes_impl()
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security definer
set search_path = pg_catalog, private
as $function$
  select
    d.profile_id,
    coalesce(d.public_data, '{}'::jsonb)
      || jsonb_build_object(
        'SuperLikeCount', coalesce(super_likes.received_count, 0),
        'SuperLikedYou', exists (
          select 1 from public.super_likes sent_to_viewer
          where sent_to_viewer.from_profile_id = d.profile_id
            and sent_to_viewer.to_profile_id = viewer.id
        )
      )
  from public.people viewer
  join public.likes incoming on incoming.to_id = viewer.id
  join private.discover_profiles_impl() d on d.profile_id = incoming.from_id
  left join lateral (
    select count(*)::integer as received_count
    from public.super_likes sl
    where sl.to_profile_id = d.profile_id
  ) super_likes on true
  where viewer.user_id = auth.uid()
    and private.account_can_write_impl()
    and not exists (
      select 1 from public.likes reciprocal
      where reciprocal.from_id = viewer.id
        and reciprocal.to_id = incoming.from_id
    )
    and not exists (
      select 1 from private.profile_passes passed
      where passed.passer_id = viewer.id
        and passed.passed_id = incoming.from_id
    )
  order by
    exists (
      select 1 from public.super_likes sent_to_viewer
      where sent_to_viewer.from_profile_id = d.profile_id
        and sent_to_viewer.to_profile_id = viewer.id
    ) desc,
    coalesce(super_likes.received_count, 0) desc,
    lower(coalesce(d.public_data->>'Name', ''));
$function$;
revoke all on function private.list_incoming_likes_impl() from public, anon, authenticated;
grant execute on function private.list_incoming_likes_impl() to authenticated;


-- A passed profile leaves the active Sent Likes list but the like record remains
-- available for relationship history and future moderation.
create or replace function private.list_my_sent_likes_impl()
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security definer
set search_path to ''
as $function$
  select candidate.profile_id, candidate.public_data
  from public.people viewer
  join public.likes sent on sent.from_id = viewer.id
  join private.discover_profiles_impl() candidate on candidate.profile_id = sent.to_id
  where viewer.user_id = auth.uid()
    and private.account_can_write_impl()
    and not exists (
      select 1 from private.profile_passes passed
      where passed.passer_id = viewer.id and passed.passed_id = candidate.profile_id
    )
    and not exists (
      select 1 from public.super_likes sent_super
      where sent_super.from_profile_id = viewer.id and sent_super.to_profile_id = candidate.profile_id
    )
    and not exists (
      select 1 from public.likes reciprocal
      where reciprocal.from_id = sent.to_id and reciprocal.to_id = viewer.id
    )
  order by lower(coalesce(candidate.public_data->>'Name', '')), candidate.profile_id;
$function$;
revoke all on function private.list_my_sent_likes_impl() from public, anon, authenticated;
grant execute on function private.list_my_sent_likes_impl() to authenticated;


-- Send a Super Like from Passed Profiles and remove the pass atomically. The
-- original Super Like row and wallet transaction remain intact.
create or replace function private.send_super_like_from_passed_profile_impl(p_target_profile_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_sender bigint;
  v_remaining integer;
begin
  select id into v_sender from public.people where user_id = auth.uid();
  if v_sender is null then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;

  v_remaining := private.send_super_like_impl(p_target_profile_id);

  delete from private.profile_passes
  where passer_id = v_sender and passed_id = p_target_profile_id;
  if not found then
    raise exception 'Profile is not in your passed list' using errcode = 'P0002';
  end if;

  return v_remaining;
end;
$function$;
revoke all on function private.send_super_like_from_passed_profile_impl(bigint) from public, anon, authenticated;

create or replace function public.send_super_like_from_passed_profile(p_target_profile_id bigint)
returns integer
language sql
security definer
set search_path = ''
as $function$
  select private.send_super_like_from_passed_profile_impl(p_target_profile_id);
$function$;
revoke all on function public.send_super_like_from_passed_profile(bigint) from public, anon;
grant execute on function public.send_super_like_from_passed_profile(bigint) to authenticated;

notify pgrst, 'reload schema';
