CREATE OR REPLACE FUNCTION private.discover_profile_photos_for_profiles_impl(p_profile_ids bigint[])
 RETURNS TABLE(profile_id bigint, photo_path text, photo_position integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'private'
AS $function$
  select ph.profile_id, ph.path, ph.position
  from public.profile_photos ph
  join public.people p on p.id = ph.profile_id
  join public.account_deletion_state owner_state on owner_state.user_id = p.user_id and owner_state.status = 'active'
  join public.people viewer on viewer.user_id = auth.uid()
  where auth.uid() is not null
    and private.account_can_write_impl()
    and p_profile_ids is not null
    and pg_catalog.cardinality(p_profile_ids) between 1 and 100
    and ph.profile_id = any(p_profile_ids)
    and (
      exists (select 1 from private.discover_profiles_impl() d where d.profile_id = ph.profile_id)
      or exists (select 1 from public.blocks b where b.blocker_id = viewer.id and b.blocked_id = ph.profile_id)
    )
    and ph.is_public is true
    and p.user_id is not null
    and pg_catalog.split_part(ph.path, '/', 1) = p.user_id::text
    and coalesce((
      select ce.granted from private.consent_events ce
      where ce.user_id = p.user_id and ce.consent_type = 'photos'
      order by ce.id desc limit 1
    ), false)
  order by ph.position asc, ph.id asc;
$function$;

CREATE OR REPLACE FUNCTION public.submit_profile_report(p_reported_profile_id bigint, p_reason text, p_details text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'auth'
AS $function$
declare
  v_reporter_id bigint;
  v_report_id bigint;
  v_reason text;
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
  values (v_reporter_id, p_reported_profile_id, v_reason, nullif(btrim(p_details), ''))
  returning id into v_report_id;

  return v_report_id;
end;
$function$;
