-- Catalog/security regression tests for profile bio, sexuality consent, Super Likes,
-- email verification, location removal and first-contact message requests.
-- Run after applying the Incluna profile/social migration.

do $test$
declare
  v_definition text;
  v_constraint text;
  v_rls boolean;
  v_function record;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'people' and column_name = 'is_verified'
  ) then
    raise exception 'people.is_verified is missing';
  end if;


  select pg_get_functiondef('private.get_my_profile_impl()'::regprocedure)
    into v_definition;
  if position('auth.uid()' in v_definition) = 0
     or position('account_can_write' in v_definition) = 0
     or position('session_is_active_impl' in v_definition) = 0 then
    raise exception 'Owner profile projection must enforce identity and active session/account state';
  end if;
  if not has_function_privilege('authenticated', 'public.get_my_profile()'::regprocedure, 'EXECUTE')
     or has_function_privilege('anon', 'public.get_my_profile()'::regprocedure, 'EXECUTE')
     or has_function_privilege('anon', 'private.get_my_profile_impl()'::regprocedure, 'EXECUTE') then
    raise exception 'Owner profile projection RPC privileges are incorrect';
  end if;

  select pg_get_constraintdef(c.oid)
    into v_constraint
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
   where n.nspname = 'private' and t.relname = 'consent_events'
     and c.contype = 'c'
     and pg_get_constraintdef(c.oid) ilike '%consent_type%';
  if v_constraint is null or position('sexuality' in v_constraint) = 0 or position('photos' in v_constraint) = 0 then
    raise exception 'Sexuality is not included in the consent event allowlist';
  end if;

  select pg_get_functiondef('private.record_profile_consent(text,boolean,text)'::regprocedure)
    into v_definition;
  if position('basics.sexuality' in v_definition) = 0 then
    raise exception 'Sexuality consent cannot be recorded and revoked through the existing consent ledger';
  end if;

  select pg_get_functiondef('private.set_my_profile_sexuality_impl(text,boolean,text)'::regprocedure)
    into v_definition;
  if position('data = coalesce(data' in v_definition) = 0
     or position('- ''Sexuality''' in v_definition) = 0
     or position('- ''basics.sexuality''' in v_definition) = 0
     or position('2026-12-sexuality-1' in v_definition) = 0 then
    raise exception 'Sexuality consent revocation must remove the sensitive value and its visibility, and consent version must be pinned';
  end if;

  select pg_get_functiondef('private.update_my_visibility(jsonb)'::regprocedure)
    into v_definition;
  if position('basics.sexuality' in v_definition) = 0
     or position('when ''sexuality'' then profile_data' in v_definition) = 0 then
    raise exception 'Public visibility for sexuality does not require a current consent grant and a stored value';
  end if;

  select pg_get_functiondef('private.update_my_profile_field(text,jsonb)'::regprocedure)
    into v_definition;
  if position('basics.sexuality' in v_definition) > 0 then
    raise exception 'Sexuality must not bypass the explicit-consent RPC through generic profile editing';
  end if;

  select pg_get_functiondef('private.can_access_conversation_impl(uuid)'::regprocedure)
    into v_definition;
  if position('message_requests' in v_definition) = 0
     or position('r.status = ''accepted''' in v_definition) = 0 then
    raise exception 'Accepted message requests are not authorized for conversation access';
  end if;

  select pg_get_functiondef('private.send_message_impl(uuid,text,uuid)'::regprocedure)
    into v_definition;
  if position('message_requests' in v_definition) = 0
     or position('r.status = ''accepted''' in v_definition) = 0 then
    raise exception 'Accepted message requests cannot send messages';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and indexname = 'conversations_one_active_pair_idx'
      and indexdef ilike '%unique%'
      and indexdef ilike '%where (status = ''active''::text)%'
  ) then
    raise exception 'Active conversations must be unique per participant pair';
  end if;

  for v_function in
    select *
    from (values
      ('public.update_my_profile_bio(text,boolean)'::regprocedure),
      ('public.set_my_profile_sexuality(text,boolean,text)'::regprocedure),
      ('public.remove_my_profile_location()'::regprocedure),
      ('public.send_super_like(bigint)'::regprocedure),
      ('public.list_my_super_likes()'::regprocedure),
      ('public.get_my_super_like_balance()'::regprocedure),
      ('public.create_message_request(bigint,text)'::regprocedure),
      ('public.list_my_message_requests()'::regprocedure),
      ('public.respond_to_message_request(uuid,boolean)'::regprocedure),
      ('public.sync_my_profile_email_verification()'::regprocedure),
      ('public.get_public_profile_verification(bigint)'::regprocedure),
      ('public.get_profile_for_message_request(bigint)'::regprocedure)
    ) as functions(oid)
  loop
    if not has_function_privilege('authenticated', v_function.oid, 'EXECUTE') then
      raise exception 'authenticated cannot execute public RPC %', v_function.oid::regprocedure;
    end if;
    if has_function_privilege('anon', v_function.oid, 'EXECUTE') then
      raise exception 'anon can execute public RPC %', v_function.oid::regprocedure;
    end if;
    select prosecdef into v_rls from pg_proc where oid = v_function.oid;
    if v_rls then
      raise exception 'Public RPC % must use SECURITY INVOKER', v_function.oid::regprocedure;
    end if;
  end loop;

  for v_function in
    select *
    from (values
      ('private.update_my_profile_bio_impl(text,boolean)'::regprocedure),
      ('private.set_my_profile_sexuality_impl(text,boolean,text)'::regprocedure),
      ('private.remove_my_profile_location_impl()'::regprocedure),
      ('private.send_super_like_impl(bigint)'::regprocedure),
      ('private.list_my_super_likes_impl()'::regprocedure),
      ('private.get_my_super_like_balance_impl()'::regprocedure),
      ('private.create_message_request_impl(bigint,text)'::regprocedure),
      ('private.list_my_message_requests_impl()'::regprocedure),
      ('private.respond_to_message_request_impl(uuid,boolean)'::regprocedure),
      ('private.sync_my_profile_email_verification_impl()'::regprocedure),
      ('private.get_public_profile_verification_impl(bigint)'::regprocedure),
      ('private.get_profile_for_message_request_impl(bigint)'::regprocedure)
    ) as functions(oid)
  loop
    if not has_function_privilege('authenticated', v_function.oid, 'EXECUTE') then
      raise exception 'authenticated cannot invoke private RPC implementation % through its wrapper', v_function.oid::regprocedure;
    end if;
    if has_function_privilege('anon', v_function.oid, 'EXECUTE') then
      raise exception 'anon can execute private RPC implementation %', v_function.oid::regprocedure;
    end if;
    select prosecdef into v_rls from pg_proc where oid = v_function.oid;
    if not v_rls then
      raise exception 'Private RPC implementation % must use SECURITY DEFINER', v_function.oid::regprocedure;
    end if;
  end loop;

  for v_function in
    select * from (values
      ('public.super_likes'::regclass),
      ('public.super_like_wallets'::regclass),
      ('public.super_like_transactions'::regclass),
      ('public.super_like_purchase_orders'::regclass),
      ('public.message_requests'::regclass)
    ) as tables(oid)
  loop
    select relrowsecurity into v_rls from pg_class where oid = v_function.oid;
    if not v_rls then
      raise exception 'RLS is not enabled on %', v_function.oid::regclass;
    end if;
    if has_table_privilege('authenticated', v_function.oid, 'SELECT')
       or has_table_privilege('authenticated', v_function.oid, 'INSERT')
       or has_table_privilege('authenticated', v_function.oid, 'UPDATE')
       or has_table_privilege('authenticated', v_function.oid, 'DELETE') then
      raise exception 'Authenticated has direct table access to %', v_function.oid::regclass;
    end if;
  end loop;

  select pg_get_functiondef('private.update_my_profile_bio_impl(text,boolean)'::regprocedure)
    into v_definition;
  if position('profile.bio' in v_definition) = 0
     or position('500' in v_definition) = 0 then
    raise exception 'Bio storage/visibility validation is missing';
  end if;

  select pg_get_functiondef('private.remove_my_profile_location_impl()'::regprocedure)
    into v_definition;
  if position('for update' in lower(v_definition)) = 0
     or position('delete from private.profile_locations' in lower(v_definition)) = 0 then
    raise exception 'Location removal is not serialized with location saves';
  end if;

  select pg_get_functiondef('private.sync_my_profile_email_verification_impl()'::regprocedure)
    into v_definition;
  if position('email_confirmed_at' in v_definition) = 0
     or position('auth.users' in v_definition) = 0 then
    raise exception 'Verified status is not derived from Supabase Auth';
  end if;

  select pg_get_functiondef('private.send_super_like_impl(bigint)'::regprocedure)
    into v_definition;
  if position('pg_advisory_xact_lock' in v_definition) = 0
     or position('super_like_transactions' in v_definition) = 0 then
    raise exception 'Super Like spending is not serialized or ledgered';
  end if;

  if position('insert into public.super_like_wallets(profile_id)' in v_definition) = 0
     or position('on conflict (profile_id) do nothing' in v_definition) = 0
     or position('welcome:v1' in v_definition) > 0 then
    raise exception 'Wallet creation must be idempotent and must not duplicate its welcome ledger entry';
  end if;

  select pg_get_functiondef('private.record_super_like_wallet_opening_grant()'::regprocedure)
    into v_definition;
  if position('new.balance' in v_definition) = 0
     or position('welcome:v1' in v_definition) = 0
     or position('on conflict (profile_id, external_reference)' in v_definition) = 0 then
    raise exception 'New wallets must record exactly one idempotent welcome ledger grant';
  end if;

  select column_default into v_definition
  from information_schema.columns
  where table_schema = 'public' and table_name = 'super_like_wallets' and column_name = 'balance';
  if v_definition is null or position('3' in v_definition) = 0 then
    raise exception 'New Super Like wallets must start with three credits';
  end if;

  select pg_get_functiondef('private.create_message_request_impl(bigint,text)'::regprocedure)
    into v_definition;
  if position('pg_advisory_xact_lock' in v_definition) = 0
     or position('for update' in lower(v_definition)) = 0
     or position('message request daily limit' in lower(v_definition)) = 0 then
    raise exception 'Message requests lack pair/account serialization or rate limiting';
  end if;

  select pg_get_functiondef('private.respond_to_message_request_impl(uuid,boolean)'::regprocedure)
    into v_definition;
  if position('p_accept is null' in v_definition) = 0 then
    raise exception 'Message request response must reject a null decision';
  end if;

  raise notice 'PASS: profile/social RPC privileges, consent, message authorization and private-table RLS';
end;
$test$;
