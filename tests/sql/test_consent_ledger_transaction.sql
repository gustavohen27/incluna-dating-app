-- Transactional smoke tests for the Incluna consent migration.
-- Run in Supabase SQL Editor as a privileged role.
-- Uses one existing test Auth user and rolls back all profile/ledger changes.
-- Do not run against a real user's email; change the address to a disposable test account.

begin;

do $test$
declare
    test_user uuid;
    hook_result jsonb;
    event_count integer;
    profile_row public.people%rowtype;
begin
    select id into test_user
      from auth.users
     where email = 'gustavohenrique55546@gmail.com';

    if test_user is null then
        raise exception 'Required disposable test account was not found';
    end if;

    if exists (select 1 from public.people where user_id = test_user) then
        raise exception 'Test account already has a profile; choose a profile-free test account';
    end if;

    if not exists (
        select 1 from public.account_deletion_state
         where user_id = test_user and status = 'active'
    ) then
        raise exception 'Test account must be active';
    end if;

    -- Hook accepts all required declarations and rejects missing declarations.
    hook_result := public.incluna_before_user_created(
        jsonb_build_object(
            'user', jsonb_build_object(
                'user_metadata', jsonb_build_object(
                    'adult_declaration', true,
                    'terms_accepted', true,
                    'privacy_accepted', true,
                    'terms_version', 'test-only'
                )
            )
        )
    );
    if hook_result <> '{}'::jsonb then
        raise exception 'Valid signup declarations were rejected: %', hook_result;
    end if;

    hook_result := public.incluna_before_user_created(
        jsonb_build_object(
            'user', jsonb_build_object(
                'user_metadata', jsonb_build_object(
                    'adult_declaration', true,
                    'terms_accepted', false,
                    'privacy_accepted', true,
                    'terms_version', 'test-only'
                )
            )
        )
    );
    if not (hook_result ? 'error') then
        raise exception 'Signup without terms acceptance was not rejected';
    end if;

    perform set_config('request.jwt.claim.sub', test_user::text, true);

    insert into public.people (data, user_id, visibility)
    values (
        '{"Name":"Consent Test","Age":25,"Gender":"woman","Interested in":"all","Religion":"Agnostic"}'::jsonb,
        test_user,
        '{"basics.gender":"public","basics.interested_in":"public","lifestyle.religion":"public"}'::jsonb
    );

    -- Grant is recorded while the value remains available.
    perform public.record_profile_consent('gender', true, 'test-only');
    select count(*) into event_count
      from private.consent_events
     where user_id = test_user
       and consent_type = 'gender'
       and granted = true;
    if event_count <> 1 then
        raise exception 'Expected one gender grant event; got %', event_count;
    end if;

    -- Revocation removes both the profile value and public-visibility setting.
    perform public.record_profile_consent('gender', false, null);
    select * into profile_row from public.people where user_id = test_user;
    if profile_row.data ? 'Gender' then
        raise exception 'Gender value remained after revocation';
    end if;
    if profile_row.visibility ? 'basics.gender' then
        raise exception 'Gender visibility remained after revocation';
    end if;

    select count(*) into event_count
      from private.consent_events
     where user_id = test_user and consent_type = 'gender';
    if event_count <> 2 then
        raise exception 'Expected grant and revoke events; got %', event_count;
    end if;

    -- Invalid consent categories must be rejected.
    begin
        perform public.record_profile_consent('unknown_field', true, 'test-only');
        raise exception 'Unsupported consent type was accepted';
    exception
        when others then
            if sqlerrm not like 'Unsupported consent type%' then
                raise;
            end if;
    end;

    -- A deleting account must not be allowed to record consent.
    update public.account_deletion_state
       set status = 'deleting',
           deletion_started_at = now()
     where user_id = test_user;

    begin
        perform public.record_profile_consent('religion', true, 'test-only');
        raise exception 'A deleting account was allowed to record consent';
    exception
        when others then
            if sqlerrm not like 'Active authenticated account required%' then
                raise;
            end if;
    end;
end;
$test$;

rollback;
