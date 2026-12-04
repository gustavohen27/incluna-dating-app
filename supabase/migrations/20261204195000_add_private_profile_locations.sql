-- Private, coarse-grained profile locations for distance-aware discovery.
-- Exact device coordinates are rounded before persistence and never exposed to clients.

create extension if not exists postgis with schema extensions;

create table private.profile_locations (
  profile_id bigint primary key
    references public.people(id) on delete cascade,
  point extensions.geography(point, 4326) not null,
  city text not null check (char_length(btrim(city)) between 2 and 100),
  state text not null check (char_length(btrim(state)) between 2 and 80),
  country_code text not null default 'BR' check (country_code = 'BR'),
  source text not null check (source in ('gps', 'manual')),
  updated_at timestamptz not null default clock_timestamp(),
  constraint profile_locations_point_valid check (
    extensions.st_y(point::extensions.geometry) between -34 and 6
    and extensions.st_x(point::extensions.geometry) between -74 and -34
  )
);

create index profile_locations_point_gist_idx
  on private.profile_locations using gist (point);

alter table private.profile_locations enable row level security;
revoke all on table private.profile_locations from public, anon, authenticated;

comment on table private.profile_locations is
  'Private coarse profile locations. Never expose coordinates; use the distance RPC only.';

create or replace function private.save_my_profile_location_impl(
  p_latitude double precision,
  p_longitude double precision,
  p_city text,
  p_state text,
  p_source text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_profile_id bigint;
  v_latitude double precision;
  v_longitude double precision;
begin
  if v_user_id is null or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;

  if p_latitude is null or p_longitude is null
     or p_latitude not between -34 and 6
     or p_longitude not between -74 and -34
     or p_city is null or char_length(btrim(p_city)) not between 2 and 100
     or p_state is null or char_length(btrim(p_state)) not between 2 and 80
     or p_source not in ('gps', 'manual') then
    raise exception 'Invalid profile location' using errcode = '22023';
  end if;

  v_latitude := round(p_latitude::numeric, 2)::double precision;
  v_longitude := round(p_longitude::numeric, 2)::double precision;

  select id into v_profile_id
  from public.people
  where user_id = v_user_id
  for update;

  if v_profile_id is null then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  insert into private.profile_locations (
    profile_id, point, city, state, country_code, source, updated_at
  )
  values (
    v_profile_id,
    extensions.st_setsrid(extensions.st_makepoint(v_longitude, v_latitude), 4326)::extensions.geography,
    btrim(p_city),
    btrim(p_state),
    'BR',
    p_source,
    clock_timestamp()
  )
  on conflict (profile_id) do update
    set point = excluded.point,
        city = excluded.city,
        state = excluded.state,
        source = excluded.source,
        updated_at = clock_timestamp();
end;
$function$;

revoke all on function private.save_my_profile_location_impl(double precision, double precision, text, text, text)
  from public, anon, authenticated;

create or replace function public.save_my_profile_location(
  p_latitude double precision,
  p_longitude double precision,
  p_city text,
  p_state text,
  p_source text
)
returns void
language sql
security definer
set search_path = ''
as $function$
  select private.save_my_profile_location_impl(
    p_latitude, p_longitude, p_city, p_state, p_source
  );
$function$;

revoke all on function public.save_my_profile_location(double precision, double precision, text, text, text)
  from public, anon;
grant execute on function public.save_my_profile_location(double precision, double precision, text, text, text)
  to authenticated;

create or replace function private.delete_my_profile_location_impl()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;

  delete from private.profile_locations location
  using public.people person
  where person.user_id = v_user_id
    and location.profile_id = person.id;
end;
$function$;

revoke all on function private.delete_my_profile_location_impl()
  from public, anon, authenticated;

create or replace function public.delete_my_profile_location()
returns void
language sql
security definer
set search_path = ''
as $function$
  select private.delete_my_profile_location_impl();
$function$;

revoke all on function public.delete_my_profile_location() from public, anon;
grant execute on function public.delete_my_profile_location() to authenticated;

create or replace function private.get_my_profile_location_impl()
returns table(city text, state text, source text)
language sql
stable
security definer
set search_path = ''
as $function$
  select location.city, location.state, location.source
  from private.profile_locations location
  join public.people person on person.id = location.profile_id
  where person.user_id = auth.uid()
    and private.session_is_active_impl()
    and public.account_can_write();
$function$;

revoke all on function private.get_my_profile_location_impl()
  from public, anon, authenticated;

create or replace function public.get_my_profile_location()
returns table(city text, state text, source text)
language sql
stable
security definer
set search_path = ''
as $function$
  select * from private.get_my_profile_location_impl();
$function$;

revoke all on function public.get_my_profile_location() from public, anon;
grant execute on function public.get_my_profile_location() to authenticated;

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
  from (
    select distinct unnest(p_profile_ids) as profile_id
  ) target
  join public.people target_person on target_person.id = target.profile_id
  join private.profile_locations target_location on target_location.profile_id = target.profile_id
  join private.profile_locations viewer_location on viewer_location.profile_id = v_viewer_id
  where target.profile_id <> v_viewer_id
    and private.profile_is_discoverable_impl(target.profile_id)
    and not exists (
      select 1 from public.blocks block_row
      where (block_row.blocker_id = v_viewer_id and block_row.blocked_id = target.profile_id)
         or (block_row.blocker_id = target.profile_id and block_row.blocked_id = v_viewer_id)
    );
end;
$function$;

revoke all on function private.get_profile_distances_impl(bigint[])
  from public, anon, authenticated;

create or replace function public.get_profile_distances(p_profile_ids bigint[])
returns table(profile_id bigint, distance_km integer)
language sql
stable
security definer
set search_path = ''
as $function$
  select * from private.get_profile_distances_impl(p_profile_ids);
$function$;

revoke all on function public.get_profile_distances(bigint[]) from public, anon;
grant execute on function public.get_profile_distances(bigint[]) to authenticated;
