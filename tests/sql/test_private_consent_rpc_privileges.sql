-- The public consent RPC remains available to authenticated users,
-- while its SECURITY DEFINER implementation stays inaccessible directly.
select
  has_function_privilege('authenticated',
    'public.record_profile_consent(text,boolean,text)', 'EXECUTE')
    as authenticated_can_use_public_wrapper,
  has_function_privilege('anon',
    'public.record_profile_consent(text,boolean,text)', 'EXECUTE')
    as anon_can_use_public_wrapper,
  has_function_privilege('authenticated',
    'private.record_profile_consent(text,boolean,text)', 'EXECUTE')
    as authenticated_can_call_private_implementation,
  (select prosecdef from pg_proc
    where oid='public.record_profile_consent(text,boolean,text)'::regprocedure)
    as public_wrapper_is_security_definer;
