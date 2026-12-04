drop function if exists public.get_my_profile_location();
drop function if exists private.get_my_profile_location_impl();

create or replace function private.get_my_profile_location_impl()
returns table(city text, state text, country_code text, source text)
language sql
stable
security definer
set search_path = ''
as $function$
  select location.city, location.state, location.country_code, location.source
  from private.profile_locations location
  join public.people person on person.id = location.profile_id
  where person.user_id = auth.uid()
    and private.session_is_active_impl()
    and public.account_can_write();
$function$;

revoke all on function private.get_my_profile_location_impl()
  from public, anon, authenticated;

create or replace function public.get_my_profile_location()
returns table(city text, state text, country_code text, source text)
language sql
stable
security definer
set search_path = ''
as $function$
  select * from private.get_my_profile_location_impl();
$function$;

revoke all on function public.get_my_profile_location() from public, anon;
grant execute on function public.get_my_profile_location() to authenticated;
