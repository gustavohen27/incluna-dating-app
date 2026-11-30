-- Correct the stable profile-field identifier for the interested_in consent.
-- Applied after photo_consent_ledger_and_enforcement on production.

create or replace function private.record_profile_consent(
    p_consent_type text,
    p_granted boolean,
    p_version text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
    current_user_id uuid;
    field_name text;
    field_id text;
    profile_data jsonb;
    profile_exists boolean := false;
    source_value text := 'profile_management';
begin
    current_user_id := auth.uid();

    if current_user_id is null or not public.account_can_write() then
        raise exception 'Active authenticated account required';
    end if;
    if p_granted is null then
        raise exception 'Consent decision is required';
    end if;

    if p_consent_type = 'photos' then
        perform 1 from auth.users where id = current_user_id for update;
        if not found then
            raise exception 'Authenticated account not found';
        end if;

        perform 1 from public.people
         where user_id = current_user_id
         for update;
        profile_exists := found;

        if p_granted then
            if nullif(trim(coalesce(p_version, '')), '') is null then
                raise exception 'Photo consent version is required';
            end if;
        else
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
            if nullif(trim(coalesce(p_version, '')), '') is null then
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
        nullif(trim(coalesce(p_version, '')), ''), source_value
    );
end;
$$;

revoke all on function private.record_profile_consent(text, boolean, text)
    from public, anon, authenticated;
grant execute on function private.record_profile_consent(text, boolean, text)
    to authenticated;