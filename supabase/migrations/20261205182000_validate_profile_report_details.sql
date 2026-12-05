create or replace function public.submit_profile_report(
  p_reported_profile_id bigint,
  p_reason text,
  p_details text default null
)
returns bigint
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_reporter_id bigint;
  v_report_id bigint;
  v_reason text;
  v_details text;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  v_reason := btrim(coalesce(p_reason, ''));
  if v_reason not in (
    'spam', 'harassment', 'inappropriate_content',
    'fake_profile', 'underage', 'other'
  ) then
    raise exception 'invalid_report_reason' using errcode = '22023';
  end if;

  if p_reported_profile_id is null then
    raise exception 'reported_profile_required' using errcode = '22004';
  end if;

  if p_details is not null and char_length(p_details) > 2000 then
    raise exception 'report_details_too_long' using errcode = '22001';
  end if;

  v_details := nullif(btrim(p_details), '');
  if v_details is not null
     and translate(v_details, chr(9) || chr(10) || chr(13), '') ~ '[[:cntrl:]]' then
    raise exception 'invalid_report_details' using errcode = '22023';
  end if;

  select p.id into v_reporter_id
  from public.people p
  where p.user_id = auth.uid()
  limit 1;

  if v_reporter_id is null then
    raise exception 'reporter_profile_not_found' using errcode = '42501';
  end if;

  if v_reporter_id = p_reported_profile_id then
    raise exception 'cannot_report_self' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.people p
    where p.id = p_reported_profile_id
  ) then
    raise exception 'reported_profile_not_found' using errcode = 'P0002';
  end if;

  insert into public.reports(reporter_id, reported_id, reason, details)
  values (v_reporter_id, p_reported_profile_id, v_reason, v_details)
  returning id into v_report_id;

  return v_report_id;
end;
$function$;

revoke all on function public.submit_profile_report(bigint, text, text) from public, anon;
grant execute on function public.submit_profile_report(bigint, text, text) to authenticated;
