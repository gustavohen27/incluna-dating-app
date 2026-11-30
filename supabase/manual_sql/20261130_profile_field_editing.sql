-- Incluna profile-field editing contract.
-- REVIEW ONLY: do not execute until the project owner explicitly approves.
-- Updates one allowlisted field atomically under the authenticated user's row lock.
-- Sensitive consent fields (Gender, Interested in, Religion) remain excluded and
-- must continue using record_profile_consent.

create or replace function private.update_my_profile_field(
    p_field_id text,
    p_value jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
    current_user_id uuid;
    field_name text;
    value_text text;
    value_number numeric;
    profile_data jsonb;
    updated_data jsonb;
    required_field boolean := false;
    allowed_values text[];
begin
    current_user_id := auth.uid();

    if current_user_id is null or not public.account_can_write() then
        raise exception 'Active authenticated account required';
    end if;

    field_name := case p_field_id
        when 'basics.display_name' then 'Name'
        when 'basics.age' then 'Age'
        when 'basics.city' then 'City'
        when 'basics.looking_for' then 'Looking for'
        when 'basics.relationship_status' then 'Relationship status'
        when 'basics.relationship_type' then 'Relationship type'
        when 'personality.mbti' then 'MBTI'
        when 'personality.big_five_sloan' then 'Big 5 (SLOAN)'
        when 'personality.big_five_extraversion' then 'Big 5 Extraversion'
        when 'personality.big_five_neuroticism' then 'Big 5 Neuroticism'
        when 'personality.big_five_conscientiousness' then 'Big 5 Conscientiousness'
        when 'personality.big_five_agreeableness' then 'Big 5 Agreeableness'
        when 'personality.big_five_openness' then 'Big 5 Openness'
        when 'personality.enneagram' then 'Enneagram'
        when 'personality.socionics' then 'Socionics'
        when 'personality.alignment' then 'Alignment'
        when 'personality.instinctual_variant' then 'Instinctual Variant'
        when 'personality.tritype' then 'Tritype'
        when 'personality.temperaments' then 'Temperaments'
        when 'personality.classic_jungian' then 'Classic Jungian'
        when 'appearance.hair_color' then 'Hair color'
        when 'appearance.hair_type' then 'Hair type'
        when 'appearance.body_type' then 'Body type'
        when 'appearance.body_shape' then 'Body shape'
        when 'appearance.nose_type' then 'Nose type'
        when 'appearance.eye_shape' then 'Eye shape'
        when 'appearance.eye_color' then 'Eye color'
        when 'appearance.face_shape' then 'Face shape'
        when 'lifestyle.gym' then 'Gym'
        when 'lifestyle.children' then 'Children'
        when 'lifestyle.education_level' then 'Education level'
        when 'lifestyle.drink' then 'Drink'
        when 'lifestyle.smoke' then 'Smoke'
        when 'lifestyle.zodiac' then 'Zodiac'
        else null
    end;

    if field_name is null then
        raise exception 'Unknown or consent-protected profile field';
    end if;

    required_field := p_field_id in (
        'basics.display_name', 'basics.age', 'basics.city',
        'basics.looking_for', 'basics.relationship_status'
    );

    if p_value is null or p_value = 'null'::jsonb
       or (jsonb_typeof(p_value) = 'string' and p_value #>> '{}' = '') then
        if required_field then
            raise exception 'This profile field is required';
        end if;
    elsif p_field_id = 'basics.age' then
        if jsonb_typeof(p_value) <> 'number' then
            raise exception 'Age must be a number';
        end if;
        value_number := (p_value #>> '{}')::numeric;
        if value_number <> trunc(value_number) or value_number < 18 or value_number > 100 then
            raise exception 'Age must be an integer from 18 to 100';
        end if;
    else
        if jsonb_typeof(p_value) <> 'string' then
            raise exception 'Profile value must be text';
        end if;
        value_text := btrim(p_value #>> '{}');

        if required_field and value_text = '' then
            raise exception 'This profile field is required';
        end if;

        if p_field_id = 'basics.display_name' and (char_length(value_text) < 2 or char_length(value_text) > 80) then
            raise exception 'Name must contain 2 to 80 characters';
        elsif p_field_id = 'basics.city' and (char_length(value_text) < 2 or char_length(value_text) > 100) then
            raise exception 'City must contain 2 to 100 characters';
        end if;

        allowed_values := case p_field_id
            when 'basics.looking_for' then array['life partner','marriage','dating','friendship','mutual connection']
            when 'basics.relationship_status' then array['single','widowed','married','dating someone','divorced']
            when 'basics.relationship_type' then array['monogamous','open-relationship','polygamous']
            when 'personality.mbti' then array['INTJ','INTP','ENTJ','ENTP','INFJ','INFP','ENFJ','ENFP','ISTJ','ISFJ','ESTJ','ESFJ','ISTP','ISFP','ESTP','ESFP']
            when 'personality.big_five_extraversion' then array['Low','Medium','High']
            when 'personality.big_five_neuroticism' then array['Low','Medium','High']
            when 'personality.big_five_conscientiousness' then array['Low','Medium','High']
            when 'personality.big_five_agreeableness' then array['Low','Medium','High']
            when 'personality.big_five_openness' then array['Low','Medium','High']
            when 'personality.enneagram' then array['1w9','1w2','2w1','2w3','3w2','3w4','4w3','4w5','5w4','5w6','6w5','6w7','7w6','7w8','8w7','8w9','9w8','9w1']
            when 'personality.socionics' then array['ILE','SEI','ESE','LII','EIE','LSI','SLE','IEI','SEE','ILI','LIE','ESI','LSE','EII','IEE','SLI']
            when 'personality.alignment' then array['Lawful Good','Neutral Good','Chaotic Good','Lawful Neutral','True Neutral','Chaotic Neutral','Lawful Evil','Neutral Evil','Chaotic Evil']
            when 'personality.instinctual_variant' then array['sp/sx','sp/so','sx/sp','sx/so','so/sp','so/sx']
            when 'personality.temperaments' then array['Sanguine','Choleric','Melancholic','Phlegmatic']
            when 'personality.classic_jungian' then array['Ni','Ne','Si','Se','Ti','Te','Fi','Fe']
            when 'appearance.hair_color' then array['black','brown','dark-brown','blonde','ginger','grayish','other']
            when 'appearance.hair_type' then array['1A','1B','1C','2A','2B','2C','3A','3B','3C','4A','4B','4C']
            when 'appearance.body_type' then array['Ectomorph','Mesomorph','Endomorph']
            when 'appearance.body_shape' then array['Hourglass','Pear','Apple','Rectangle','Inverted Triangle']
            when 'appearance.nose_type' then array['Aquiline','Greek','Hooked','Upturned','Button','Bulbous','Fleshy','Nubian','Flat','Crooked']
            when 'appearance.eye_shape' then array['almond','round','hooded','monolid','upturned','downturned','deep-set','protruding']
            when 'appearance.eye_color' then array['brown','blue','hazel','amber','gray','green','violet','red']
            when 'appearance.face_shape' then array['oval','round','square','heart','diamond','Oblong']
            when 'lifestyle.gym' then array['never','almost never','sometimes','every day']
            when 'lifestyle.children' then array['I have no kids','I don''t want','I''d like to have','I have kids and I want more','I have kids and I don''t want more']
            when 'lifestyle.education_level' then array['elementary Education','high School','undergraduate','postgraduate','technical education','homeschooling','none','other']
            when 'lifestyle.drink' then array['never','often','sometimes','sober','trying to stop','socially']
            when 'lifestyle.smoke' then array['never','often','sometimes','trying to stop','socially']
            when 'lifestyle.zodiac' then array['Aries','Taurus','Gemini','Cancer','Leo','Virgo','Libra','Scorpio','Sagittarius','Capricorn','Aquarius','Pisces']
            else null
        end;

        if p_field_id = 'personality.big_five_sloan'
           and value_text <> 'Don''t know'
           and value_text !~ '^[SR][LC][OU][AE][NI]
            raise exception 'Invalid Big Five SLOAN value';
        elsif p_field_id = 'personality.tritype'
           and value_text !~ '^([891][234][567]|[891][567][234]|[234][891][567]|[234][567][891]|[567][891][234]|[567][234][891]) then
            raise exception 'Invalid Tritype value';
        elsif allowed_values is not null
           and value_text <> 'Don''t know'
           and not (value_text = any(allowed_values)) then
            raise exception 'Invalid option for profile field';
        end if;
    end if;

    select data into profile_data
      from public.people
     where user_id = current_user_id
     for update;

    if not found then
        raise exception 'Profile not found';
    end if;

    if p_value is null or p_value = 'null'::jsonb
       or (jsonb_typeof(p_value) = 'string' and btrim(p_value #>> '{}') = '') then
        update public.people
           set data = coalesce(data, '{}'::jsonb) - field_name,
               visibility = coalesce(visibility, '{}'::jsonb) || jsonb_build_object(p_field_id, 'private')
         where user_id = current_user_id
         returning data into updated_data;
    else
        update public.people
           set data = jsonb_set(
               coalesce(data, '{}'::jsonb),
               array[field_name],
               case when p_field_id = 'basics.age' then p_value else to_jsonb(btrim(p_value #>> '{}')) end,
               true
           )
         where user_id = current_user_id
         returning data into updated_data;
    end if;

    return updated_data;
end;
$$;

revoke all on function private.update_my_profile_field(text, jsonb)
    from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.update_my_profile_field(text, jsonb)
    to authenticated;

create or replace function public.update_my_profile_field(
    p_field_id text,
    p_value jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
    return private.update_my_profile_field(p_field_id, p_value);
end;
$$;

revoke all on function public.update_my_profile_field(text, jsonb)
    from public, anon, authenticated;
grant execute on function public.update_my_profile_field(text, jsonb)
    to authenticated;
 then
            raise exception 'Invalid Tritype value';
        elsif allowed_values is not null
           and value_text <> 'Don''t know'
           and not (value_text = any(allowed_values)) then
            raise exception 'Invalid option for profile field';
        end if;
    end if;

    select data into profile_data
      from public.people
     where user_id = current_user_id
     for update;

    if not found then
        raise exception 'Profile not found';
    end if;

    if p_value is null or p_value = 'null'::jsonb
       or (jsonb_typeof(p_value) = 'string' and btrim(p_value #>> '{}') = '') then
        update public.people
           set data = coalesce(data, '{}'::jsonb) - field_name,
               visibility = coalesce(visibility, '{}'::jsonb) || jsonb_build_object(p_field_id, 'private')
         where user_id = current_user_id
         returning data into updated_data;
    else
        update public.people
           set data = jsonb_set(
               coalesce(data, '{}'::jsonb),
               array[field_name],
               case when p_field_id = 'basics.age' then p_value else to_jsonb(btrim(p_value #>> '{}')) end,
               true
           )
         where user_id = current_user_id
         returning data into updated_data;
    end if;

    return updated_data;
end;
$$;

revoke all on function private.update_my_profile_field(text, jsonb)
    from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.update_my_profile_field(text, jsonb)
    to authenticated;

create or replace function public.update_my_profile_field(
    p_field_id text,
    p_value jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
    return private.update_my_profile_field(p_field_id, p_value);
end;
$$;

revoke all on function public.update_my_profile_field(text, jsonb)
    from public, anon, authenticated;
grant execute on function public.update_my_profile_field(text, jsonb)
    to authenticated;
 then
            raise exception 'Invalid Big Five SLOAN value';
        elsif p_field_id = 'personality.tritype'
           and value_text !~ '^([891][234][567]|[891][567][234]|[234][891][567]|[234][567][891]|[567][891][234]|[567][234][891]) then
            raise exception 'Invalid Tritype value';
        elsif allowed_values is not null
           and value_text <> 'Don''t know'
           and not (value_text = any(allowed_values)) then
            raise exception 'Invalid option for profile field';
        end if;
    end if;

    select data into profile_data
      from public.people
     where user_id = current_user_id
     for update;

    if not found then
        raise exception 'Profile not found';
    end if;

    if p_value is null or p_value = 'null'::jsonb
       or (jsonb_typeof(p_value) = 'string' and btrim(p_value #>> '{}') = '') then
        update public.people
           set data = coalesce(data, '{}'::jsonb) - field_name,
               visibility = coalesce(visibility, '{}'::jsonb) || jsonb_build_object(p_field_id, 'private')
         where user_id = current_user_id
         returning data into updated_data;
    else
        update public.people
           set data = jsonb_set(
               coalesce(data, '{}'::jsonb),
               array[field_name],
               case when p_field_id = 'basics.age' then p_value else to_jsonb(btrim(p_value #>> '{}')) end,
               true
           )
         where user_id = current_user_id
         returning data into updated_data;
    end if;

    return updated_data;
end;
$$;

revoke all on function private.update_my_profile_field(text, jsonb)
    from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.update_my_profile_field(text, jsonb)
    to authenticated;

create or replace function public.update_my_profile_field(
    p_field_id text,
    p_value jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
    return private.update_my_profile_field(p_field_id, p_value);
end;
$$;

revoke all on function public.update_my_profile_field(text, jsonb)
    from public, anon, authenticated;
grant execute on function public.update_my_profile_field(text, jsonb)
    to authenticated;
 then
            raise exception 'Invalid Tritype value';
        elsif allowed_values is not null
           and value_text <> 'Don''t know'
           and not (value_text = any(allowed_values)) then
            raise exception 'Invalid option for profile field';
        end if;
    end if;

    select data into profile_data
      from public.people
     where user_id = current_user_id
     for update;

    if not found then
        raise exception 'Profile not found';
    end if;

    if p_value is null or p_value = 'null'::jsonb
       or (jsonb_typeof(p_value) = 'string' and btrim(p_value #>> '{}') = '') then
        update public.people
           set data = coalesce(data, '{}'::jsonb) - field_name,
               visibility = coalesce(visibility, '{}'::jsonb) || jsonb_build_object(p_field_id, 'private')
         where user_id = current_user_id
         returning data into updated_data;
    else
        update public.people
           set data = jsonb_set(
               coalesce(data, '{}'::jsonb),
               array[field_name],
               case when p_field_id = 'basics.age' then p_value else to_jsonb(btrim(p_value #>> '{}')) end,
               true
           )
         where user_id = current_user_id
         returning data into updated_data;
    end if;

    return updated_data;
end;
$$;

revoke all on function private.update_my_profile_field(text, jsonb)
    from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.update_my_profile_field(text, jsonb)
    to authenticated;

create or replace function public.update_my_profile_field(
    p_field_id text,
    p_value jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
    return private.update_my_profile_field(p_field_id, p_value);
end;
$$;

revoke all on function public.update_my_profile_field(text, jsonb)
    from public, anon, authenticated;
grant execute on function public.update_my_profile_field(text, jsonb)
    to authenticated;
