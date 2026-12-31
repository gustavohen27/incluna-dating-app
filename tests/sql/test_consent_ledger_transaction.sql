-- Transactional smoke tests for the Incluna consent migration.
-- Run in Supabase SQL Editor as a privileged role.
-- Uses one existing disposable Auth user and rolls back all changes.
-- Do not run against a real user's email; change it to a profile-free test account.

begin;

do $test$
declare
    test_user uuid;
    hook_result jsonb;
    event_count integer;
    profile_row public.people%rowtype;
    v_consent_type text;
    field_name text;
    field_id text;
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

    -- The Before User Created hook accepts complete declarations.
    hook_result := public.incluna_before_user_created(
        jsonb_build_object('user', jsonb_build_object('user_metadata',
            jsonb_build_object('adult_declaration', true, 'terms_accepted', true,
                'privacy_accepted', true, 'terms_version', 'test-only')))
    );
    if hook_result <> '{}'::jsonb then
        raise exception 'Valid signup declarations were rejected: %', hook_result;
    end if;

    -- Each mandatory declaration is independently required.
    foreach v_consent_type in array array['adult_declaration', 'terms', 'privacy']
    loop
        hook_result := public.incluna_before_user_created(
            jsonb_build_object('user', jsonb_build_object('user_metadata',
                jsonb_build_object(
                    'adult_declaration', v_consent_type <> 'adult_declaration',
                    'terms_accepted', v_consent_type <> 'terms',
                    'privacy_accepted', v_consent_type <> 'privacy',
                    'terms_version', 'test-only'
                )))
        );
        if not (hook_result ? 'error') then
            raise exception 'Hook accepted signup without %', v_consent_type;
        end if;
    end loop;

    perform set_config('request.jwt.claim.sub', test_user::text, true);

    insert into public.people (data, user_id, visibility)
    values (
        '{"Name":"Consent Test","Age":25,"Gender":"woman","Interested in":"all","Religion":"Agnostic","Sexuality":"bisexual"}'::jsonb,
        test_user,
        '{"basics.gender":"public","basics.interested_in":"public","lifestyle.religion":"public","basics.sexuality":"private"}'::jsonb
    );

    -- Grant and revoke each optional sensitive-data consent independently.
    foreach v_consent_type in array array['gender', 'interested_in', 'religion', 'sexuality']
    loop
        if v_consent_type = 'gender' then
            field_name := 'Gender';
            field_id := 'basics.gender';
        elsif v_consent_type = 'interested_in' then
            field_name := 'Interested in';
            field_id := 'basics.interested_in';
        elsif v_consent_type = 'sexuality' then
            field_name := 'Sexuality';
            field_id := 'basics.sexuality';
        else
            field_name := 'Religion';
            field_id := 'lifestyle.religion';
        end if;

        perform public.record_profile_consent(v_consent_type, true, 'test-only');
        select count(*) into event_count
          from private.consent_events ce
         where ce.user_id = test_user
           and ce.consent_type = v_consent_type
           and granted = true;
        if event_count < 1 then
            raise exception 'Grant event missing for %', v_consent_type;
        end if;

        perform public.record_profile_consent(v_consent_type, false, null);
        select * into profile_row from public.people where user_id = test_user;
        if profile_row.data ? field_name then
            raise exception '% value remained after revocation', field_name;
        end if;
        if profile_row.visibility ? field_id then
            raise exception '% visibility remained after revocation', field_id;
        end if;

        select count(*) into event_count
          from private.consent_events ce
         where ce.user_id = test_user and ce.consent_type = v_consent_type;
        if event_count <> 2 then
            raise exception 'Expected grant and revoke events for %; got %',
                v_consent_type, event_count;
        end if;
    end loop;

    -- Invalid consent categories must be rejected.
    begin
        perform public.record_profile_consent('unknown_field', true, 'test-only');
        raise exception 'Unsupported consent type was accepted';
    exception when others then
        if sqlerrm not like 'Unsupported consent type%' then
            raise;
        end if;
    end;

    -- A deleting account must not be allowed to record consent.
    update public.account_deletion_state
       set status = 'deleting', deletion_started_at = now()
     where user_id = test_user;

    begin
        perform public.record_profile_consent('religion', true, 'test-only');
        raise exception 'A deleting account was allowed to record consent';
    exception when others then
        if sqlerrm not like 'Active authenticated account required%' then
            raise;
        end if;
    end;
end;
$test$;

rollback;
