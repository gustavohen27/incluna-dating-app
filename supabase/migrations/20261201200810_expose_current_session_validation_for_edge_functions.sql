create or replace function public.session_is_active()
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public', 'private'
as $function$
  select private.session_is_active_impl();
$function$;

revoke all on function public.session_is_active() from public;
revoke all on function public.session_is_active() from anon;
grant execute on function public.session_is_active() to authenticated;
