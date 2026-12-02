create or replace function private.capture_signup_consent_events()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, private
as $function$
declare
    metadata jsonb;
    version_value text;
begin
    metadata := coalesce(NEW.raw_user_meta_data, '{}'::jsonb);
    version_value := nullif(trim(metadata ->> 'terms_version'), '');

    if metadata ->> 'adult_declaration' = 'true'
       and metadata ->> 'terms_accepted' = 'true'
       and metadata ->> 'privacy_accepted' = 'true'
    then
        if version_value is distinct from '2026-12-draft-2' then
            raise exception 'Unsupported terms and privacy consent version';
        end if;

        insert into private.consent_events (
            user_id, consent_type, granted, policy_version, source
        )
        values
            (NEW.id, 'adult_declaration', true, version_value, 'signup'),
            (NEW.id, 'terms', true, version_value, 'signup'),
            (NEW.id, 'privacy', true, version_value, 'signup');
    elsif metadata ?| array['adult_declaration', 'terms_accepted', 'privacy_accepted', 'terms_version'] then
        raise exception 'Complete signup consent is required';
    end if;

    return NEW;
end;
$function$;

create or replace function private.record_profile_consent(
    p_consent_type text,
    p_granted boolean,
    p_version text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, private
as $function$
declare
    current_user_id uuid;
    field_name text;
    field_id text;
    profile_data jsonb;
    profile_exists boolean := false;
    source_value text := 'profile_management';
    normalized_version text := nullif(trim(coalesce(p_version, '')), '');
begin
    current_user_id := auth.uid();

    if current_user_id is null or not public.account_can_write() then
        raise exception 'Active authenticated account required';
    end if;
    if p_granted is null then
        raise exception 'Consent decision is required';
    end if;

    if p_consent_type = 'photos' then
        if p_granted and normalized_version is distinct from '2026-11-photo-1' then
            raise exception 'Unsupported photo consent version';
        end if;

        perform 1 from auth.users where id = current_user_id for update;
        if not found then
            raise exception 'Authenticated account not found';
        end if;

        perform 1 from public.people
         where user_id = current_user_id
         for update;
        profile_exists := found;

        if not p_granted then
            update public.profile_photos ph
               set is_public = false
              from public.people p
             where p.id = ph.profile_id
               and p.user_id = current_user_id
               and ph.is_public = true;
        end if;

        source_value := case
            when profile_exists then 'profile_management'
            else 'onboarding'
        end;
    else
        if p_consent_type = 'gender' then
            field_name := 'Gender';
            field_id := 'basics.gender';
        elsif p_consent_type = 'interested_in' then
            field_name := 'Interested in';
            field_id := 'basics.interested_in';
        elsif p_consent_type = 'religion' then
            field_name := 'Religion';
            field_id := 'lifestyle.religion';
        else
            raise exception 'Unsupported consent type';
        end if;

        select data into profile_data
          from public.people
         where user_id = current_user_id
         for update;
        if not found then
            raise exception 'Profile not found';
        end if;

        if p_granted then
            if nullif(trim(coalesce(profile_data ->> field_name, '')), '') is null
               or profile_data ->> field_name = 'Don''t know'
            then
                raise exception 'A value is required for this consent';
            end if;
            if normalized_version is null then
                raise exception 'Consent version is required';
            end if;
        else
            update public.people
               set data = coalesce(data, '{}'::jsonb) - field_name,
                   visibility = coalesce(visibility, '{}'::jsonb) - field_id
             where user_id = current_user_id;
        end if;
    end if;

    insert into private.consent_events (
        user_id, consent_type, granted, policy_version, source
    )
    values (
        current_user_id, p_consent_type, p_granted,
        normalized_version, source_value
    );
end;
$function$;
