CREATE OR REPLACE FUNCTION private.profile_is_discoverable_impl(p_profile_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.people p
    WHERE p.id = p_profile_id
      AND p.is_discoverable IS TRUE
      AND char_length(btrim(coalesce(p.data ->> 'Name', ''))) BETWEEN 2 AND 80
      AND (p.data ->> 'Age') ~ '^(1[89]|[2-9][0-9]|100)$'
      AND p.visibility ->> 'basics.display_name' = 'public'
      AND p.visibility ->> 'basics.age' = 'public'
  );
$function$;

CREATE OR REPLACE FUNCTION private.save_my_profile_changes_impl(
  p_values jsonb,
  p_visibility jsonb,
  p_is_discoverable boolean,
  p_photos jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile_id bigint;
  v_entry record;
  v_photo jsonb;
  v_data jsonb;
  v_visibility jsonb;
  v_photo_count integer;
  v_payload_count integer;
  v_latest_photo_consent boolean;
BEGIN
  IF v_user_id IS NULL OR NOT public.account_can_write() THEN
    RAISE EXCEPTION 'Active authenticated account required' USING ERRCODE = '42501';
  END IF;
  IF p_values IS NULL OR jsonb_typeof(p_values) <> 'object'
     OR p_visibility IS NULL OR jsonb_typeof(p_visibility) <> 'object'
     OR p_is_discoverable IS NULL
     OR p_photos IS NULL OR jsonb_typeof(p_photos) <> 'array' THEN
    RAISE EXCEPTION 'Invalid profile changes payload' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_profile_id FROM public.people
  WHERE user_id = v_user_id FOR UPDATE;
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Profile not found' USING ERRCODE = 'P0002';
  END IF;

  FOR v_entry IN SELECT key, value FROM jsonb_each(p_values) LOOP
    PERFORM private.update_my_profile_field(v_entry.key, v_entry.value);
  END LOOP;
  IF p_visibility <> '{}'::jsonb THEN
    PERFORM private.update_my_visibility(p_visibility);
  END IF;

  PERFORM 1 FROM public.profile_photos
  WHERE profile_id = v_profile_id FOR UPDATE;
  SELECT count(*) INTO v_photo_count FROM public.profile_photos
  WHERE profile_id = v_profile_id;

  v_payload_count := jsonb_array_length(p_photos);
  IF v_payload_count <> v_photo_count OR v_payload_count > 6 THEN
    RAISE EXCEPTION 'Photo list changed. Refresh the profile and try again.' USING ERRCODE = '40001';
  END IF;

  FOR v_photo IN SELECT value FROM jsonb_array_elements(p_photos) LOOP
    IF jsonb_typeof(v_photo) <> 'object'
       OR jsonb_typeof(v_photo -> 'id') <> 'number'
       OR (v_photo ->> 'id') !~ '^[1-9][0-9]*$'
       OR jsonb_typeof(v_photo -> 'is_public') <> 'boolean'
       OR jsonb_typeof(v_photo -> 'position') <> 'number'
       OR (v_photo ->> 'position') !~ '^[0-5]$' THEN
      RAISE EXCEPTION 'Invalid photo settings entry' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF (SELECT count(DISTINCT (value ->> 'id')) FROM jsonb_array_elements(p_photos)) <> v_payload_count
     OR (SELECT count(DISTINCT (value ->> 'position')) FROM jsonb_array_elements(p_photos)) <> v_payload_count
     OR EXISTS (
       SELECT 1 FROM jsonb_array_elements(p_photos) item
       WHERE NOT EXISTS (
         SELECT 1 FROM public.profile_photos ph
         WHERE ph.id = (item ->> 'id')::bigint AND ph.profile_id = v_profile_id
       )
     )
     OR EXISTS (
       SELECT 1 FROM public.profile_photos ph
       WHERE ph.profile_id = v_profile_id
         AND NOT EXISTS (
           SELECT 1 FROM jsonb_array_elements(p_photos) item
           WHERE (item ->> 'id')::bigint = ph.id
         )
     ) THEN
    RAISE EXCEPTION 'Photo list does not match this profile' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_photos) item
    WHERE (item ->> 'is_public')::boolean
  ) THEN
    SELECT ce.granted INTO v_latest_photo_consent
    FROM private.consent_events ce
    WHERE ce.user_id = v_user_id AND ce.consent_type = 'photos'
    ORDER BY ce.created_at DESC, ce.id DESC LIMIT 1;
    IF v_latest_photo_consent IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Active photo consent required before publishing photos' USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.profile_photos ph
  SET is_public = item.is_public, position = item.position
  FROM jsonb_to_recordset(p_photos) AS item(id bigint, is_public boolean, position integer)
  WHERE ph.id = item.id AND ph.profile_id = v_profile_id;

  SELECT data, visibility INTO v_data, v_visibility
  FROM public.people WHERE id = v_profile_id;

  IF p_is_discoverable AND NOT (
    char_length(btrim(coalesce(v_data ->> 'Name', ''))) BETWEEN 2 AND 80
    AND (v_data ->> 'Age') ~ '^(1[89]|[2-9][0-9]|100)$'
    AND v_visibility ->> 'basics.display_name' = 'public'
    AND v_visibility ->> 'basics.age' = 'public'
  ) THEN
    RAISE EXCEPTION 'Name and age must be valid and public before enabling discovery' USING ERRCODE = '23514';
  END IF;

  UPDATE public.people SET is_discoverable = p_is_discoverable WHERE id = v_profile_id;
  RETURN jsonb_build_object(
    'is_discoverable', p_is_discoverable, 'data', v_data, 'visibility', v_visibility,
    'photos', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', ph.id, 'is_public', ph.is_public, 'position', ph.position
      ) ORDER BY ph.position, ph.id), '[]'::jsonb)
      FROM public.profile_photos ph WHERE ph.profile_id = v_profile_id
    )
  );
END;
$function$;