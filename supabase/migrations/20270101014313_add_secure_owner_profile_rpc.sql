-- Owner-only profile projection for server-rendered account pages.
-- The app must not depend on direct SELECT access to public.people.

create or replace function private.get_my_profile_impl()
returns table(
  id bigint,
  data jsonb,
  visibility jsonb,
  is_discoverable boolean,
  is_verified boolean
)
language sql
stable
security definer
set search_path = ''
as $function$
  select p.id, p.data, p.visibility, p.is_discoverable, p.is_verified
  from public.people p
  where p.user_id = auth.uid()
    and public.account_can_write()
    and private.session_is_active_impl();
$function$;
revoke all on function private.get_my_profile_impl() from public, anon, authenticated;

create or replace function public.get_my_profile()
returns table(
  id bigint,
  data jsonb,
  visibility jsonb,
  is_discoverable boolean,
  is_verified boolean
)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from private.get_my_profile_impl();
$function$;
revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;
grant execute on function private.get_my_profile_impl() to authenticated;
