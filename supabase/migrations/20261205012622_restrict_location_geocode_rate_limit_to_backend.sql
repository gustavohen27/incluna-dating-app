drop function if exists public.claim_location_geocode_request();

drop function if exists private.claim_location_geocode_request_impl();

create or replace function private.claim_location_geocode_request_impl(
  p_user_id uuid,
  p_session_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_last_requested_at timestamptz;
begin
  if p_user_id is null or p_session_id is null then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from auth.sessions s
    join public.account_deletion_state state
      on state.user_id = s.user_id
     and state.status = 'active'
    where s.id = p_session_id
      and s.user_id = p_user_id
      and (s.not_after is null or s.not_after > now())
  ) then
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

revoke all on function private.claim_location_geocode_request_impl(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function private.claim_location_geocode_request_impl(uuid, uuid)
  to postgres;

create or replace function public.claim_location_geocode_request(
  p_user_id uuid,
  p_session_id uuid
)
returns boolean
language sql
security definer
set search_path = ''
as $function$
  select private.claim_location_geocode_request_impl(p_user_id, p_session_id);
$function$;

revoke all on function public.claim_location_geocode_request(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.claim_location_geocode_request(uuid, uuid)
  to service_role;
