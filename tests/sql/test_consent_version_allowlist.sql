-- Verify that the deployed consent RPCs enforce the versions currently
-- declared by legal.py and frontend/lib/auth/constants.ts.
do $$
declare
    signup_definition text := pg_get_functiondef('private.capture_signup_consent_events()'::regprocedure);
    profile_definition text := pg_get_functiondef('private.record_profile_consent(text,boolean,text)'::regprocedure);
begin
    if position('2026-12-draft-2' in signup_definition) = 0 then
        raise exception 'Signup consent does not enforce the current terms/privacy version';
    end if;

    if position('Unsupported terms and privacy consent version' in signup_definition) = 0 then
        raise exception 'Signup consent version mismatch is not rejected';
    end if;

    if position('Complete signup consent is required' in signup_definition) = 0 then
        raise exception 'Partial signup consent is not rejected';
    end if;

    if position('2026-11-photo-1' in profile_definition) = 0 then
        raise exception 'Photo consent does not enforce the current photo consent version';
    end if;

    if position('Unsupported photo consent version' in profile_definition) = 0 then
        raise exception 'Unsupported photo consent version is not rejected';
    end if;

    if exists (
        select 1
          from private.consent_events
         where granted
           and (
             (consent_type in ('adult_declaration', 'terms', 'privacy')
               and policy_version is distinct from '2026-12-draft-2')
             or
             (consent_type = 'photos'
               and policy_version is distinct from '2026-11-photo-1')
           )
    ) then
        raise exception 'Existing granted consent events contain unsupported versions';
    end if;
end;
$$;
