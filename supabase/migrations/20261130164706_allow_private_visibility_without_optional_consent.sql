create or replace function private.update_my_visibility(
    p_settings jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
    current_user_id uuid;
    profile_data jsonb;
    resulting_visibility jsonb;
    entry record;
    consent_type_value text;
    latest_granted boolean;
    optional_value text;
begin
    current_user_id := auth.uid();

    if current_user_id is null
       or not public.account_can_write() then
        raise exception 'Active authenticated account required';
    end if;

    if p_settings is null
       or jsonb_typeof(p_settings) is distinct from 'object'
       or p_settings = '{}'::jsonb then
        raise exception 'A non-empty settings object is required';
    end if;

    select data
      into profile_data
      from public.people
     where user_id = current_user_id
     for update;

    if not found then
        raise exception 'Profile not found';
    end if;

    for entry in
        select key, value from jsonb_each(p_settings)
    loop
        if entry.key not in (
            'basics.display_name',
            'basics.age',
            'basics.city',
            'basics.looking_for',
            'basics.relationship_status',
            'basics.relationship_type',
            'basics.gender',
            'basics.interested_in',
            'personality.mbti',
            'personality.enneagram',
            'personality.socionics',
            'personality.alignment',
            'personality.instinctual_variant',
            'personality.tritype',
            'personality.temperaments',
            'personality.big_five_sloan',
            'personality.classic_jungian',
            'personality.big_five_extraversion',
            'personality.big_five_neuroticism',
            'personality.big_five_conscientiousness',
            'personality.big_five_agreeableness',
            'personality.big_five_openness',
            'appearance.hair_color',
            'appearance.hair_type',
            'appearance.body_type',
            'appearance.body_shape',
            'appearance.nose_type',
            'appearance.eye_shape',
            'appearance.eye_color',
            'appearance.face_shape',
            'lifestyle.gym',
            'lifestyle.children',
            'lifestyle.religion',
            'lifestyle.education_level',
            'lifestyle.drink',
            'lifestyle.smoke',
            'lifestyle.zodiac'
        )
        and entry.key !~ '^custom\.[A-Za-z0-9_-]+$' then
            raise exception 'Unknown profile field ID';
        end if;

        if jsonb_typeof(entry.value) is distinct from 'string'
           or entry.value #>> '{}' not in ('public', 'private') then
            raise exception 'Invalid visibility value';
        end if;

        consent_type_value := case entry.key
            when 'basics.gender' then 'gender'
            when 'basics.interested_in' then 'interested_in'
            when 'lifestyle.religion' then 'religion'
            else null
        end;

        -- A private setting is always allowed. Publishing optional personal
        -- information requires the latest explicit consent grant.
        if consent_type_value is not null
           and entry.value #>> '{}' = 'public' then
            select granted
              into latest_granted
              from private.consent_events
             where user_id = current_user_id
               and consent_type = consent_type_value
             order by created_at desc, id desc
             limit 1;

            if latest_granted is distinct from true then
                raise exception 'Consent required for public visibility';
            end if;

            optional_value := case consent_type_value
                when 'gender' then profile_data ->> 'Gender'
                when 'interested_in' then profile_data ->> 'Interested in'
                when 'religion' then profile_data ->> 'Religion'
            end;

            if nullif(trim(coalesce(optional_value, '')), '') is null
               or optional_value = 'Don''t know' then
                raise exception 'A valid profile value is required';
            end if;
        end if;
    end loop;

    -- Atomic JSONB merge preserves every key not explicitly changed.
    update public.people
       set visibility = coalesce(visibility, '{}'::jsonb) || p_settings
     where user_id = current_user_id
     returning visibility into resulting_visibility;

    return resulting_visibility;
end;
$$;

revoke all on function private.update_my_visibility(jsonb)
    from public, anon, authenticated;

grant usage on schema private to authenticated;
grant execute on function private.update_my_visibility(jsonb)
    to authenticated;

create or replace function public.update_my_visibility(
    p_settings jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
    return private.update_my_visibility(p_settings);
end;
$$;

revoke all on function public.update_my_visibility(jsonb)
    from public, anon, authenticated;

grant execute on function public.update_my_visibility(jsonb)
    to authenticated;;
