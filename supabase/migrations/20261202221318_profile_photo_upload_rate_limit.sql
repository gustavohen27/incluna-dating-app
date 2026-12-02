create table private.profile_photo_upload_rate_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts between 1 and 11),
  updated_at timestamptz not null default clock_timestamp()
);

alter table private.profile_photo_upload_rate_limits enable row level security;
revoke all on private.profile_photo_upload_rate_limits from public, anon, authenticated, service_role;

create or replace function public.consume_profile_photo_upload_rate_limit()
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

revoke all on function public.consume_profile_photo_upload_rate_limit() from public, anon;
grant execute on function public.consume_profile_photo_upload_rate_limit() to authenticated;

comment on table private.profile_photo_upload_rate_limits is
  'One rolling hourly upload-attempt counter per Auth user; rows are removed with the Auth account.';
comment on function public.consume_profile_photo_upload_rate_limit() is
  'Atomically consumes one of 10 profile-photo upload attempts per authenticated user per rolling hour. Returns false after the limit.';
