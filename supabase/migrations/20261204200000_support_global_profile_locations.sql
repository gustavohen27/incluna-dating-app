-- Allow Incluna locations outside Brazil while retaining safe coordinate validation.
alter table private.profile_locations
  drop constraint if exists profile_locations_point_valid,
  drop constraint if exists profile_locations_country_code_check,
  add constraint profile_locations_point_valid check (
    extensions.st_y(point::extensions.geometry) between -90 and 90
    and extensions.st_x(point::extensions.geometry) between -180 and 180
  ),
  add constraint profile_locations_country_code_check check (country_code ~ '^[A-Z]{2}$');

drop function if exists public.save_my_profile_location(double precision,double precision,text,text,text);
drop function if exists private.save_my_profile_location_impl(double precision,double precision,text,text,text);

create or replace function private.save_my_profile_location_impl(
  p_latitude double precision,
  p_longitude double precision,
  p_city text,
  p_state text,
  p_country_code text,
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
  v_city_label text;
begin
  if v_user_id is null or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;

  if p_latitude is null or p_longitude is null
     or p_latitude not between -90 and 90
     or p_longitude not between -180 and 180
     or p_city is null or char_length(btrim(p_city)) not between 2 and 100
     or p_state is null or char_length(btrim(p_state)) not between 2 and 80
     or p_country_code is null or p_country_code !~ '^[A-Z]{2}$'
     or p_source is null or p_source not in ('gps', 'manual') then
    raise exception 'Invalid profile location' using errcode = '22023';
  end if;

  v_latitude := round(p_latitude::numeric, 2)::double precision;
  v_longitude := round(p_longitude::numeric, 2)::double precision;
  v_city_label := btrim(p_city) || ', ' || btrim(p_state);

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
    btrim(p_city), btrim(p_state), p_country_code, p_source, clock_timestamp()
  )
  on conflict (profile_id) do update
    set point = excluded.point,
        city = excluded.city,
        state = excluded.state,
        country_code = excluded.country_code,
        source = excluded.source,
        updated_at = clock_timestamp();

  update public.people
  set data = jsonb_set(coalesce(data, '{}'::jsonb), '{City}', to_jsonb(v_city_label), true)
  where id = v_profile_id;
end;
$function$;

revoke all on function private.save_my_profile_location_impl(double precision,double precision,text,text,text,text)
  from public, anon, authenticated;

create or replace function public.save_my_profile_location(
  p_latitude double precision,
  p_longitude double precision,
  p_city text,
  p_state text,
  p_country_code text,
  p_source text
)
returns void
language sql
security definer
set search_path = ''
as $function$
  select private.save_my_profile_location_impl(
    p_latitude, p_longitude, p_city, p_state, p_country_code, p_source
  );
$function$;

revoke all on function public.save_my_profile_location(double precision,double precision,text,text,text,text)
  from public, anon;
grant execute on function public.save_my_profile_location(double precision,double precision,text,text,text,text)
  to authenticated;
