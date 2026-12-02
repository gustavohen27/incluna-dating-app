CREATE OR REPLACE FUNCTION private.create_my_profile_impl(
  p_name text,
  p_age integer,
  p_city text,
  p_looking_for text,
  p_relationship_status text
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'private'
AS $function$
DECLARE
  current_user_id uuid := auth.uid();
  created_profile_id bigint;
BEGIN
  IF current_user_id IS NULL OR NOT private.account_can_write_impl() THEN
    RAISE EXCEPTION 'Active authenticated account required'
      USING ERRCODE = '42501';
  END IF;

  IF p_name IS NULL
     OR char_length(btrim(p_name)) NOT BETWEEN 2 AND 80
     OR p_age IS NULL
     OR p_age NOT BETWEEN 18 AND 100
     OR p_city IS NULL
     OR char_length(btrim(p_city)) NOT BETWEEN 2 AND 100
     OR p_looking_for IS NULL
     OR p_looking_for NOT IN (
       'life partner', 'marriage', 'dating', 'friendship', 'mutual connection'
     )
     OR p_relationship_status IS NULL
     OR p_relationship_status NOT IN (
       'single', 'widowed', 'married', 'dating someone', 'divorced'
     )
  THEN
    RAISE EXCEPTION 'Invalid onboarding profile data'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.people WHERE user_id = current_user_id
  ) THEN
    RAISE EXCEPTION 'Profile already exists'
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.people (
    user_id,
    data,
    visibility,
    is_discoverable
  )
  VALUES (
    current_user_id,
    jsonb_build_object(
      'Name', btrim(p_name),
      'Age', p_age,
      'City', btrim(p_city),
      'Looking for', p_looking_for,
      'Relationship status', p_relationship_status
    ),
    '{}'::jsonb,
    false
  )
  RETURNING id INTO created_profile_id;

  RETURN created_profile_id;
END;
$function$;

REVOKE ALL ON FUNCTION private.create_my_profile_impl(text, integer, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.create_my_profile_impl(text, integer, text, text, text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.create_my_profile(
  p_name text,
  p_age integer,
  p_city text,
  p_looking_for text,
  p_relationship_status text
)
RETURNS bigint
LANGUAGE sql
SET search_path TO 'pg_catalog'
AS $function$
  SELECT private.create_my_profile_impl(
    p_name,
    p_age,
    p_city,
    p_looking_for,
    p_relationship_status
  );
$function$;

REVOKE ALL ON FUNCTION public.create_my_profile(text, integer, text, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_my_profile(text, integer, text, text, text)
  TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON TABLE public.people
  FROM PUBLIC, anon, authenticated;
