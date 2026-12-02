-- Verify likes cannot bypass target discoverability, active-account,
-- or either-direction block checks through direct table INSERT.
-- Full positive/negative JWT integration tests require disposable authenticated users.

do $$
declare
  policy_check text;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.likes'::regclass) then
    raise exception 'RLS must remain enabled on public.likes';
  end if;

  if not has_function_privilege('authenticated', 'private.can_like_profile_impl(bigint)', 'EXECUTE') then
    raise exception 'authenticated must be able to execute the private like guard';
  end if;

  if has_function_privilege('anon', 'private.can_like_profile_impl(bigint)', 'EXECUTE')
     or exists (
       select 1
       from pg_proc p,
            lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
       where p.oid = 'private.can_like_profile_impl(bigint)'::regprocedure
         and acl.grantee = 0
         and acl.privilege_type = 'EXECUTE'
     ) then
    raise exception 'anon/PUBLIC must not execute the private like guard';
  end if;

  if (select prosecdef from pg_proc where oid = 'private.can_like_profile_impl(bigint)'::regprocedure) is not true then
    raise exception 'The private like guard must execute with its restricted definer privileges';
  end if;

  select pg_get_expr(polwithcheck, polrelid)
    into policy_check
  from pg_policy
  where polrelid = 'public.likes'::regclass
    and polname = 'insert own likes'
    and polcmd = 'a';

  if policy_check is null
     or position('can_like_profile_impl' in policy_check) = 0 then
    raise exception 'Like INSERT policy does not invoke the target eligibility guard';
  end if;

  if private.can_like_profile_impl(-1) is distinct from false then
    raise exception 'Like guard must reject requests without an authenticated active session';
  end if;
end;
$$;
