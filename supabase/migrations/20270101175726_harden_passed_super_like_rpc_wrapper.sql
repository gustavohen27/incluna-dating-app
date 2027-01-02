-- Keep the exposed RPC as SECURITY INVOKER; the private implementation
-- remains SECURITY DEFINER with explicit authenticated execution.
grant execute on function private.send_super_like_from_passed_profile_impl(bigint) to authenticated;

create or replace function public.send_super_like_from_passed_profile(p_target_profile_id bigint)
returns integer
language sql
security invoker
set search_path = ''
as $function$
  select private.send_super_like_from_passed_profile_impl(p_target_profile_id);
$function$;

revoke all on function public.send_super_like_from_passed_profile(bigint) from public, anon;
grant execute on function public.send_super_like_from_passed_profile(bigint) to authenticated;

notify pgrst, 'reload schema';
