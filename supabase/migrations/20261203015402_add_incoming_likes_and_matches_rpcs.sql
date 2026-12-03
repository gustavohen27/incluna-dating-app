create index if not exists likes_to_id_from_id_idx
on public.likes (to_id, from_id);

create or replace function private.list_incoming_likes_impl()
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security definer
set search_path = pg_catalog, private
as $function$
  select d.profile_id, d.public_data
  from public.people viewer
  join public.likes incoming
    on incoming.to_id = viewer.id
  join private.discover_profiles_impl() d
    on d.profile_id = incoming.from_id
  where viewer.user_id = auth.uid()
    and private.account_can_write_impl()
    and not exists (
      select 1 from public.likes reciprocal
      where reciprocal.from_id = viewer.id
        and reciprocal.to_id = incoming.from_id
    )
  order by lower(coalesce(d.public_data->>'Name', ''));
$function$;

create or replace function private.list_my_matches_impl()
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security definer
set search_path = pg_catalog, private
as $function$
  select d.profile_id, d.public_data
  from public.people viewer
  join public.likes sent on sent.from_id = viewer.id
  join public.likes reciprocal
    on reciprocal.from_id = sent.to_id
   and reciprocal.to_id = viewer.id
  join private.discover_profiles_impl() d on d.profile_id = sent.to_id
  where viewer.user_id = auth.uid()
    and private.account_can_write_impl()
  order by lower(coalesce(d.public_data->>'Name', ''));
$function$;

create or replace function public.list_incoming_likes()
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security invoker
set search_path = pg_catalog
as $function$
  select * from private.list_incoming_likes_impl();
$function$;

create or replace function public.list_my_matches()
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security invoker
set search_path = pg_catalog
as $function$
  select * from private.list_my_matches_impl();
$function$;

revoke all on function private.list_incoming_likes_impl() from public, anon, authenticated;
revoke all on function private.list_my_matches_impl() from public, anon, authenticated;
grant execute on function private.list_incoming_likes_impl() to authenticated;
grant execute on function private.list_my_matches_impl() to authenticated;

revoke all on function public.list_incoming_likes() from public, anon, authenticated;
revoke all on function public.list_my_matches() from public, anon, authenticated;
grant execute on function public.list_incoming_likes() to authenticated;
grant execute on function public.list_my_matches() to authenticated;

notify pgrst, 'reload schema';
