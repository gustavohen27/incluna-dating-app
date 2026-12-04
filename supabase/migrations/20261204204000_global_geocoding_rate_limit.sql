create table private.location_geocode_rate_limit (
  singleton boolean primary key default true check (singleton),
  last_requested_at timestamptz
);
insert into private.location_geocode_rate_limit(singleton) values (true);
alter table private.location_geocode_rate_limit enable row level security;
revoke all on table private.location_geocode_rate_limit from public, anon, authenticated;

create or replace function private.claim_location_geocode_request_impl()
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_last_requested_at timestamptz;
begin
  if auth.uid() is null or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;

  select last_requested_at into v_last_requested_at
  from private.location_geocode_rate_limit
  where singleton = true
  for update;

  if v_last_requested_at is not null
     and clock_timestamp() - v_last_requested_at < interval '1100 milliseconds' then
    return false;
  end if;

  update private.location_geocode_rate_limit
  set last_requested_at = clock_timestamp()
  where singleton = true;

  return true;
end;
$function$;

revoke all on function private.claim_location_geocode_request_impl()
  from public, anon, authenticated;

create or replace function public.claim_location_geocode_request()
returns boolean
language sql
security definer
set search_path = ''
as $function$
  select private.claim_location_geocode_request_impl();
$function$;

revoke all on function public.claim_location_geocode_request() from public, anon;
grant execute on function public.claim_location_geocode_request() to authenticated;
