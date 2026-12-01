-- Discovery search is always performed against the existing public projection.
-- The private implementation inherits active-account, block, own-profile and
-- field-visibility protections from private.discover_profiles_impl().
CREATE OR REPLACE FUNCTION private.discover_profiles_filtered_impl(p_filters jsonb DEFAULT '{}'::jsonb, p_mode text DEFAULT 'friendship'::text)
 RETURNS TABLE(profile_id bigint, public_data jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_filter record;
  v_label text;
begin
  if auth.uid() is null then
    return;
  end if;

  if p_filters is null or jsonb_typeof(p_filters) <> 'object' then
    raise exception 'Filters must be a JSON object' using errcode = '22023';
  end if;

  if p_mode is null or p_mode not in ('friendship', 'romance') then
    raise exception 'Invalid discovery mode' using errcode = '22023';
  end if;

  for v_filter in select key, value from jsonb_each(p_filters)
  loop
    v_label := case v_filter.key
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

    if v_label is null then
      raise exception 'Unsupported discovery filter: %', v_filter.key using errcode = '22023';
    end if;

    if v_filter.key = 'basics.age' then
      if jsonb_typeof(v_filter.value) <> 'object'
        or (v_filter.value ? 'min' and jsonb_typeof(v_filter.value->'min') <> 'number')
        or (v_filter.value ? 'max' and jsonb_typeof(v_filter.value->'max') <> 'number') then
        raise exception 'Age filter must contain numeric min/max values' using errcode = '22023';
      end if;
      if (v_filter.value ? 'min' and ((v_filter.value->>'min')::numeric <> trunc((v_filter.value->>'min')::numeric) or (v_filter.value->>'min')::integer < 18))
        or (v_filter.value ? 'max' and ((v_filter.value->>'max')::numeric <> trunc((v_filter.value->>'max')::numeric) or (v_filter.value->>'max')::integer > 100))
        or (v_filter.value ? 'min' and v_filter.value ? 'max'
          and (v_filter.value->>'min')::integer > (v_filter.value->>'max')::integer) then
        raise exception 'Age filter is outside the allowed range' using errcode = '22023';
      end if;
    elsif v_filter.key = 'basics.city' then
      if jsonb_typeof(v_filter.value) <> 'string' or length(trim(v_filter.value #>> '{}')) = 0 then
        raise exception 'City filter must be text' using errcode = '22023';
      end if;
    elsif jsonb_typeof(v_filter.value) not in ('string', 'array') then
      raise exception 'Filter values must be text or arrays of text' using errcode = '22023';
    end if;
  end loop;

  return query
  select candidate.profile_id, candidate.public_data
  from private.discover_profiles_impl() as candidate
  where
    (
      not (candidate.public_data ? 'Looking for')
      or (
        p_mode = 'friendship'
        and candidate.public_data->>'Looking for' in ('friendship', 'mutual connection')
      )
      or (
        p_mode = 'romance'
        and candidate.public_data->>'Looking for' in ('life partner', 'marriage', 'dating', 'mutual connection')
      )
    )
    and (
      not (p_filters ? 'basics.age')
      or (
        (not ((p_filters->'basics.age') ? 'min') or (candidate.public_data->>'Age')::integer >= (p_filters->'basics.age'->>'min')::integer)
        and
        (not ((p_filters->'basics.age') ? 'max') or (candidate.public_data->>'Age')::integer <= (p_filters->'basics.age'->>'max')::integer)
      )
    )
    and not exists (
      select 1
      from jsonb_each(p_filters) as selected_filter(key, value)
      where selected_filter.key <> 'basics.age'
        and (
          (
            selected_filter.key = 'basics.city'
            and position(lower(trim(selected_filter.value #>> '{}')) in lower(coalesce(candidate.public_data->>'City', ''))) = 0
          )
          or
          (
            selected_filter.key <> 'basics.city'
            and not coalesce((
              case
                when jsonb_typeof(selected_filter.value) = 'array' then exists (
                  select 1
                  from jsonb_array_elements_text(selected_filter.value) as option_value(value)
                  where candidate.public_data->>case selected_filter.key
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
                  end = option_value.value
                )
                else candidate.public_data->>case selected_filter.key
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
                end = selected_filter.value #>> '{}'
              end
            ), false)
          )
        )
    );
end;
$function$
;

CREATE OR REPLACE FUNCTION public.discover_profiles_filtered(p_filters jsonb DEFAULT '{}'::jsonb, p_mode text DEFAULT 'friendship'::text)
 RETURNS TABLE(profile_id bigint, public_data jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select * from private.discover_profiles_filtered_impl(p_filters, p_mode);
$function$
;

revoke all on function private.discover_profiles_filtered_impl(jsonb, text) from public, anon;
grant execute on function private.discover_profiles_filtered_impl(jsonb, text) to authenticated;
revoke all on function public.discover_profiles_filtered(jsonb, text) from public, anon;
grant execute on function public.discover_profiles_filtered(jsonb, text) to authenticated;
