create or replace function private.consume_profile_photo_upload_rate_limit_impl()
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_attempts integer;
begin
  if v_user_id is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  insert into private.profile_photo_upload_rate_limits as limits
    (user_id, window_started_at, attempts)
  values
    (v_user_id, clock_timestamp(), 1)
  on conflict (user_id) do update
  set
    window_started_at = case
      when limits.window_started_at <= clock_timestamp() - interval '1 hour'
        then clock_timestamp()
      else limits.window_started_at
    end,
    attempts = case
      when limits.window_started_at <= clock_timestamp() - interval '1 hour'
        then 1
      else least(limits.attempts + 1, 11)
    end,
    updated_at = clock_timestamp()
  returning attempts into v_attempts;

  return v_attempts <= 10;
end;
$function$;

revoke all on function private.consume_profile_photo_upload_rate_limit_impl() from public, anon, authenticated;
grant execute on function private.consume_profile_photo_upload_rate_limit_impl() to authenticated;

create or replace function public.consume_profile_photo_upload_rate_limit()
returns boolean
language sql
security invoker
set search_path = ''
as $function$
  select private.consume_profile_photo_upload_rate_limit_impl();
$function$;

revoke all on function public.consume_profile_photo_upload_rate_limit() from public, anon;
grant execute on function public.consume_profile_photo_upload_rate_limit() to authenticated;
