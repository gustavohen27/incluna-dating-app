create or replace function private.discover_profile_photos_for_profiles_impl(p_profile_ids bigint[])
returns table(profile_id bigint, photo_path text, photo_position integer)
language sql stable security definer set search_path to 'pg_catalog', 'private'
as $function$
  select discovered.profile_id, ph.path, ph.position
  from private.discover_profiles_impl() discovered
  join public.profile_photos ph on ph.profile_id = discovered.profile_id
  join public.people p on p.id = ph.profile_id
  join public.account_deletion_state owner_state on owner_state.user_id = p.user_id and owner_state.status = 'active'
  where auth.uid() is not null
    and p_profile_ids is not null
    and pg_catalog.cardinality(p_profile_ids) between 1 and 100
    and discovered.profile_id = any(p_profile_ids)
    and private.profile_is_discoverable_impl(discovered.profile_id)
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

create or replace function public.discover_profile_photos_for_profiles(p_profile_ids bigint[])
returns table(profile_id bigint, photo_path text, photo_position integer)
language sql stable security definer set search_path to ''
as $function$
  select * from private.discover_profile_photos_for_profiles_impl(p_profile_ids);
$function$;

revoke all on function public.discover_profile_photos_for_profiles(bigint[]) from public, anon;
grant execute on function public.discover_profile_photos_for_profiles(bigint[]) to authenticated;
