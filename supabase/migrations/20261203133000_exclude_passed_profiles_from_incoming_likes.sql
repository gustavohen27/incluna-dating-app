create or replace function private.list_incoming_likes_impl()
returns table(profile_id bigint, public_data jsonb)
language sql stable security definer set search_path to 'pg_catalog', 'private'
as $function$
  select d.profile_id, d.public_data
  from public.people viewer
  join public.likes incoming on incoming.to_id = viewer.id
  join private.discover_profiles_impl() d on d.profile_id = incoming.from_id
  where viewer.user_id = auth.uid()
    and private.account_can_write_impl()
    and not exists (
      select 1 from public.likes reciprocal
      where reciprocal.from_id = viewer.id and reciprocal.to_id = incoming.from_id
    )
    and not exists (
      select 1 from private.profile_passes pp
      where pp.passer_id = viewer.id and pp.passed_id = incoming.from_id
    )
  order by lower(coalesce(d.public_data->>'Name', ''));
$function$;
