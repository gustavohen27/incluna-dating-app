grant execute on function private.session_is_active_impl() to authenticated;
alter function public.session_is_active() security invoker;
