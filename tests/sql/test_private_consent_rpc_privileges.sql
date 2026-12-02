-- The public consent RPC is an invoker wrapper. Its private implementation
-- remains SECURITY DEFINER but can only be executed by authenticated users.
do $$
declare
  public_wrapper_definer boolean;
  private_impl_definer boolean;
begin
  if not has_function_privilege(
    'authenticated',
    'public.record_profile_consent(text,boolean,text)',
    'EXECUTE'
  ) then
    raise exception 'authenticated must be able to execute the public wrapper';
  end if;

  if has_function_privilege(
    'anon',
    'public.record_profile_consent(text,boolean,text)',
    'EXECUTE'
  ) then
    raise exception 'anon must not be able to execute the public wrapper';
  end if;

  if not has_function_privilege(
    'authenticated',
    'private.record_profile_consent(text,boolean,text)',
    'EXECUTE'
  ) then
    raise exception 'authenticated must be able to execute the private implementation through the invoker wrapper';
  end if;

  if has_function_privilege(
    'anon',
    'private.record_profile_consent(text,boolean,text)',
    'EXECUTE'
  ) then
    raise exception 'anon must not be able to execute the private implementation';
  end if;

  select prosecdef into public_wrapper_definer
  from pg_proc
  where oid = 'public.record_profile_consent(text,boolean,text)'::regprocedure;

  select prosecdef into private_impl_definer
  from pg_proc
  where oid = 'private.record_profile_consent(text,boolean,text)'::regprocedure;

  if public_wrapper_definer then
    raise exception 'public wrapper must use SECURITY INVOKER';
  end if;

  if not private_impl_definer then
    raise exception 'private implementation must remain SECURITY DEFINER';
  end if;
end;
$$;
