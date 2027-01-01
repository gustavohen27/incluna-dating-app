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
