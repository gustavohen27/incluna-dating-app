create or replace function public.create_my_profile(
  p_name text,
  p_age integer,
  p_city text,
  p_looking_for text,
  p_relationship_status text
)
returns bigint
language sql
security definer
set search_path to 'pg_catalog'
as $function$
  select private.create_my_profile_impl(
    p_name,
    p_age,
    p_city,
    p_looking_for,
    p_relationship_status
  );
$function$;

revoke all on function public.create_my_profile(text, integer, text, text, text)
  from public, anon;
grant execute on function public.create_my_profile(text, integer, text, text, text)
  to authenticated;
