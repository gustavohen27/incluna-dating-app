create or replace function private.discover_profiles_with_distance_impl(p_filters jsonb, p_max_distance_km integer)
returns table(profile_id bigint, public_data jsonb)
language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_viewer_profile_id bigint;
  v_viewer_point extensions.geography(point, 4326);
begin
  if auth.uid() is null or not private.session_is_active_impl() or not public.account_can_write() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if p_max_distance_km is not null and p_max_distance_km not between 1 and 5000 then
    raise exception 'Distance filter is outside the allowed range' using errcode = '22023';
  end if;
  select person.id, location.point into v_viewer_profile_id, v_viewer_point
  from public.people person
  left join private.profile_locations location on location.profile_id = person.id
  where person.user_id = auth.uid();
  if v_viewer_profile_id is null then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
  if p_max_distance_km is not null and v_viewer_point is null then
    raise exception 'Set your location before filtering by distance' using errcode = '23514';
  end if;
  return query
  select candidate.profile_id,
    case when v_viewer_point is not null and target_location.point is not null then
      candidate.public_data || jsonb_build_object(
        'Distance',
        case
          when greatest(1, ceil(extensions.st_distance(v_viewer_point, target_location.point) / 1000.0)::integer) <= 5 then 'Até 5 km'
          when greatest(1, ceil(extensions.st_distance(v_viewer_point, target_location.point) / 1000.0)::integer) <= 10 then '5–10 km'
          when greatest(1, ceil(extensions.st_distance(v_viewer_point, target_location.point) / 1000.0)::integer) <= 25 then '10–25 km'
          when greatest(1, ceil(extensions.st_distance(v_viewer_point, target_location.point) / 1000.0)::integer) <= 50 then '25–50 km'
          when greatest(1, ceil(extensions.st_distance(v_viewer_point, target_location.point) / 1000.0)::integer) <= 100 then '50–100 km'
          else '100+ km'
        end)
    else candidate.public_data end
  from public.discover_profiles_filtered(coalesce(p_filters, '{}'::jsonb)) candidate
  left join private.profile_locations target_location on target_location.profile_id = candidate.profile_id
  where p_max_distance_km is null or (
    target_location.point is not null
    and extensions.st_dwithin(v_viewer_point, target_location.point, p_max_distance_km * 1000.0)
  );
end;
$function$;

drop function public.get_profile_distances(bigint[]);
drop function private.get_profile_distances_impl(bigint[]);

create function private.get_profile_distances_impl(p_profile_ids bigint[])
returns table(profile_id bigint, distance_km text)
language plpgsql stable security definer set search_path to ''
as $function$
declare v_viewer_id bigint;
begin
  if auth.uid() is null or not private.session_is_active_impl() or not public.account_can_write() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if p_profile_ids is null or cardinality(p_profile_ids) > 100
     or exists (select 1 from unnest(p_profile_ids) id where id is null or id < 1) then
    raise exception 'Invalid profile list' using errcode = '22023';
  end if;
  select id into v_viewer_id from public.people where user_id = auth.uid();
  if v_viewer_id is null then return; end if;
  return query
  select target.profile_id,
    case
      when distance_calc.distance_value <= 5 then 'Até 5 km'
      when distance_calc.distance_value <= 10 then '5–10 km'
      when distance_calc.distance_value <= 25 then '10–25 km'
      when distance_calc.distance_value <= 50 then '25–50 km'
      when distance_calc.distance_value <= 100 then '50–100 km'
      else '100+ km'
    end
  from (select distinct unnest(p_profile_ids) as profile_id) target
  join public.people target_person on target_person.id = target.profile_id
  join private.profile_locations target_location on target_location.profile_id = target.profile_id
  join private.profile_locations viewer_location on viewer_location.profile_id = v_viewer_id
  cross join lateral (
    select greatest(1, ceil(extensions.st_distance(viewer_location.point, target_location.point) / 1000.0)::integer) as distance_value
  ) distance_calc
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

create function public.get_profile_distances(p_profile_ids bigint[])
returns table(profile_id bigint, distance_km text)
language sql stable security definer set search_path to ''
as $function$ select * from private.get_profile_distances_impl(p_profile_ids); $function$;

revoke all on function private.get_profile_distances_impl(bigint[]) from public, anon, authenticated, service_role;
grant execute on function private.get_profile_distances_impl(bigint[]) to postgres;
revoke all on function public.get_profile_distances(bigint[]) from public, anon;
grant execute on function public.get_profile_distances(bigint[]) to authenticated;
notify pgrst, 'reload schema';
