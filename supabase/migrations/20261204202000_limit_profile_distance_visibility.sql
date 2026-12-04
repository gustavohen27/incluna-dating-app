create or replace function private.get_profile_distances_impl(p_profile_ids bigint[])
returns table(profile_id bigint, distance_km integer)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_viewer_id bigint;
begin
  if auth.uid() is null or not private.session_is_active_impl()
     or not public.account_can_write() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;

  if p_profile_ids is null or cardinality(p_profile_ids) > 100
     or exists (select 1 from unnest(p_profile_ids) id where id is null or id < 1) then
    raise exception 'Invalid profile list' using errcode = '22023';
  end if;

  select id into v_viewer_id
  from public.people
  where user_id = auth.uid();

  if v_viewer_id is null then
    return;
  end if;

  return query
  select target.profile_id,
         greatest(1, ceil(extensions.st_distance(viewer_location.point, target_location.point) / 1000.0)::integer)
  from (select distinct unnest(p_profile_ids) as profile_id) target
  join public.people target_person on target_person.id = target.profile_id
  join private.profile_locations target_location on target_location.profile_id = target.profile_id
  join private.profile_locations viewer_location on viewer_location.profile_id = v_viewer_id
  where target.profile_id <> v_viewer_id
    and private.profile_is_discoverable_impl(target.profile_id)
    and not private.profile_has_prior_interaction_impl(target.profile_id)
    and not exists (
      select 1 from public.blocks block_row
      where (block_row.blocker_id = v_viewer_id and block_row.blocked_id = target.profile_id)
         or (block_row.blocker_id = target.profile_id and block_row.blocked_id = v_viewer_id)
    );
end;
$function$;

revoke all on function private.get_profile_distances_impl(bigint[])
  from public, anon, authenticated;
