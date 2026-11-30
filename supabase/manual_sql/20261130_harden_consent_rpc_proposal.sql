-- PROPOSAL ONLY — do not run until reviewed and approved.
-- Reduces the exposed SECURITY DEFINER surface for consent recording.
-- The public RPC becomes SECURITY INVOKER and delegates to a private function.
-- Assumes the "private" schema is not exposed in Supabase Data API settings.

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
begin
    current_user_id := auth.uid();

    if current_user_id is null or not public.account_can_write() then
        raise exception 'Active authenticated account required';
    end if;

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

    if p_granted is null then
        raise exception 'Consent decision is required';
    end if;

    select data
      into profile_data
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

    insert into private.consent_events (
        user_id, consent_type, granted, policy_version, source
    )
    values (
        current_user_id, p_consent_type, p_granted,
        nullif(trim(coalesce(p_version, '')), ''),
        'profile_management'
    );
end;
$$;

revoke all on function private.record_profile_consent(text, boolean, text)
    from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.record_profile_consent(text, boolean, text)
    to authenticated;

create or replace function public.record_profile_consent(
    p_consent_type text,
    p_granted boolean,
    p_version text default null
)
returns void
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
    perform private.record_profile_consent(
        p_consent_type, p_granted, p_version
    );
end;
$$;

revoke all on function public.record_profile_consent(text, boolean, text)
    from public, anon, authenticated;
grant execute on function public.record_profile_consent(text, boolean, text)
    to authenticated;
