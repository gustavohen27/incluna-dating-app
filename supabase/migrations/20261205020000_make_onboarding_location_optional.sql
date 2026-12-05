create or replace function private.create_my_profile_impl(
  p_name text,
  p_age integer,
  p_city text,
  p_looking_for text,
  p_relationship_status text
)
returns bigint
language plpgsql
security definer
set search_path to 'pg_catalog', 'private'
as $function$
declare
  current_user_id uuid := auth.uid();
  created_profile_id bigint;
  normalized_city text := nullif(btrim(p_city), '');
begin
  if current_user_id is null or not private.account_can_write_impl() then
    raise exception 'Active authenticated account required'
      using errcode = '42501';
  end if;

  if p_name is null
     or char_length(btrim(p_name)) not between 2 and 80
     or p_age is null
     or p_age not between 18 and 100
     or (normalized_city is not null and (
       char_length(normalized_city) not between 2 and 100
       or normalized_city ~ '[[:cntrl:]]'
     ))
     or p_looking_for is null
     or p_looking_for not in (
       'life partner', 'marriage', 'dating', 'friendship', 'mutual connection'
     )
     or p_relationship_status is null
     or p_relationship_status not in (
       'single', 'widowed', 'married', 'dating someone', 'divorced'
     )
  then
    raise exception 'Invalid onboarding profile data'
      using errcode = '22023';
  end if;

  if exists (
    select 1 from public.people where user_id = current_user_id
  ) then
    raise exception 'Profile already exists' using errcode = '23505';
  end if;

  insert into public.people (
    user_id,
    data,
    visibility,
    is_discoverable
  )
  values (
    current_user_id,
    jsonb_strip_nulls(jsonb_build_object(
      'Name', btrim(p_name),
      'Age', p_age,
      'City', normalized_city,
      'Looking for', p_looking_for,
      'Relationship status', p_relationship_status
    )),
    '{}'::jsonb,
    false
  )
  returning id into created_profile_id;

  return created_profile_id;
end;
$function$;

revoke all on function private.create_my_profile_impl(text, integer, text, text, text)
  from public, anon, authenticated;

create or replace function public.create_my_profile(
  p_name text,
  p_age integer,
  p_city text,
  p_looking_for text,
  p_relationship_status text
)
returns bigint
language sql
set search_path to 'pg_catalog'
as $function$
  select private.create_my_profile_impl(
    p_name,
    p_age,
    p_city,
    p_looking_for,
    p_relationship_status
  );
$function$;

revoke all on function public.create_my_profile(text, integer, text, text, text)
  from public, anon;
grant execute on function public.create_my_profile(text, integer, text, text, text)
  to authenticated;
