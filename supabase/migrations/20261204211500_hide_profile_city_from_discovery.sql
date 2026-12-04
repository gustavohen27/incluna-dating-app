-- Keep city/state private in all discovery responses.
-- The stored location remains available to the distance calculation only.

create or replace function public.discover_profiles_filtered(
  p_filters jsonb default '{}'::jsonb,
  p_mode text default 'friendship'
)
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security invoker
set search_path = ''
as $function$
  select candidate.profile_id, candidate.public_data - 'City'
  from private.discover_profiles_filtered_impl(p_filters, p_mode) as candidate;
$function$;

revoke all on function public.discover_profiles_filtered(jsonb, text) from public, anon;
grant execute on function public.discover_profiles_filtered(jsonb, text) to authenticated;

create or replace function private.discover_profiles_with_distance_impl(
  p_filters jsonb,
  p_max_distance_km integer
)
returns table(profile_id bigint, public_data jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_viewer_profile_id bigint;
  v_viewer_point extensions.geography(point, 4326);
begin
  if auth.uid() is null or not private.session_is_active_impl()
     or not public.account_can_write() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;

  if p_max_distance_km is not null and p_max_distance_km not between 1 and 5000 then
    raise exception 'Distance filter is outside the allowed range' using errcode = '22023';
  end if;

  select person.id, location.point
    into v_viewer_profile_id, v_viewer_point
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
    case
      when v_viewer_point is not null and target_location.point is not null then
        (candidate.public_data - 'City') || jsonb_build_object(
          'Distance',
          greatest(1, ceil(extensions.st_distance(v_viewer_point, target_location.point) / 1000.0)::integer)
        )
      else candidate.public_data - 'City'
    end
  from public.discover_profiles_filtered(coalesce(p_filters, '{}'::jsonb)) candidate
  left join private.profile_locations target_location on target_location.profile_id = candidate.profile_id
  where p_max_distance_km is null
     or (
       target_location.point is not null
       and extensions.st_dwithin(v_viewer_point, target_location.point, p_max_distance_km * 1000.0)
     );
end;
$function$;

revoke all on function private.discover_profiles_with_distance_impl(jsonb, integer)
  from public, anon, authenticated;

create or replace function public.discover_profiles_with_distance(
  p_filters jsonb default '{}'::jsonb,
  p_max_distance_km integer default null
)
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security definer
set search_path = ''
as $function$
  select * from private.discover_profiles_with_distance_impl(p_filters, p_max_distance_km);
$function$;

revoke all on function public.discover_profiles_with_distance(jsonb, integer)
  from public, anon;
grant execute on function public.discover_profiles_with_distance(jsonb, integer)
  to authenticated;
