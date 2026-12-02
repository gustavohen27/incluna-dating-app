-- Incluna: save profile fields, visibility, discoverability and photo settings atomically.
begin;
drop function if exists public.save_my_profile_changes(jsonb, jsonb, boolean);
drop function if exists private.save_my_profile_changes_impl(jsonb, jsonb, boolean);

create function private.save_my_profile_changes_impl(
  p_values jsonb, p_visibility jsonb, p_is_discoverable boolean, p_photos jsonb
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile_id bigint;
  v_entry record;
  v_photo jsonb;
  v_data jsonb;
  v_visibility jsonb;
  v_photo_count integer;
  v_payload_count integer;
  v_latest_photo_consent boolean;
begin
  if v_user_id is null or not public.account_can_write() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object'
     or p_visibility is null or jsonb_typeof(p_visibility) <> 'object'
     or p_is_discoverable is null
     or p_photos is null or jsonb_typeof(p_photos) <> 'array' then
    raise exception 'Invalid profile changes payload' using errcode = '22023';
  end if;

  select id into v_profile_id from public.people
  where user_id = v_user_id for update;
  if v_profile_id is null then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  for v_entry in select key, value from jsonb_each(p_values) loop
    perform private.update_my_profile_field(v_entry.key, v_entry.value);
  end loop;
  if p_visibility <> '{}'::jsonb then
    perform private.update_my_visibility(p_visibility);
  end if;

  perform 1 from public.profile_photos where profile_id = v_profile_id for update;
  select count(*) into v_photo_count from public.profile_photos where profile_id = v_profile_id;
  v_payload_count := jsonb_array_length(p_photos);
  if v_payload_count <> v_photo_count or v_payload_count > 6 then
    raise exception 'Photo list changed. Refresh the profile and try again.' using errcode = '40001';
  end if;

  for v_photo in select value from jsonb_array_elements(p_photos) loop
    if jsonb_typeof(v_photo) <> 'object'
       or jsonb_typeof(v_photo -> 'id') <> 'number'
       or (v_photo ->> 'id') !~ '^[1-9][0-9]*$'
       or jsonb_typeof(v_photo -> 'is_public') <> 'boolean'
       or jsonb_typeof(v_photo -> 'position') <> 'number'
       or (v_photo ->> 'position') !~ '^[0-5]$' then
      raise exception 'Invalid photo settings entry' using errcode = '22023';
    end if;
  end loop;

  if (select count(distinct (value ->> 'id')) from jsonb_array_elements(p_photos)) <> v_payload_count
     or (select count(distinct (value ->> 'position')) from jsonb_array_elements(p_photos)) <> v_payload_count
     or exists (
       select 1 from jsonb_array_elements(p_photos) item
       where not exists (select 1 from public.profile_photos ph
         where ph.id = (item ->> 'id')::bigint and ph.profile_id = v_profile_id)
     )
     or exists (
       select 1 from public.profile_photos ph where ph.profile_id = v_profile_id
       and not exists (select 1 from jsonb_array_elements(p_photos) item
         where (item ->> 'id')::bigint = ph.id)
     ) then
    raise exception 'Photo list does not match this profile' using errcode = '42501';
  end if;

  if exists (select 1 from jsonb_array_elements(p_photos) item
             where (item ->> 'is_public')::boolean) then
    select ce.granted into v_latest_photo_consent
    from private.consent_events ce
    where ce.user_id = v_user_id and ce.consent_type = 'photos'
    order by ce.created_at desc, ce.id desc limit 1;
    if v_latest_photo_consent is distinct from true then
      raise exception 'Active photo consent required before publishing photos' using errcode = '42501';
    end if;
  end if;

  update public.profile_photos ph
  set is_public = item.is_public, position = item.position
  from jsonb_to_recordset(p_photos) as item(id bigint, is_public boolean, position integer)
  where ph.id = item.id and ph.profile_id = v_profile_id;

  select data, visibility into v_data, v_visibility
  from public.people where id = v_profile_id;

  if p_is_discoverable and not (
    char_length(btrim(coalesce(v_data ->> 'Name', ''))) between 2 and 80
    and (v_data ->> 'Age') ~ '^(1[89]|[2-9][0-9]|100)$'
    and char_length(btrim(coalesce(v_data ->> 'City', ''))) between 2 and 100
    and v_visibility ->> 'basics.display_name' = 'public'
    and v_visibility ->> 'basics.age' = 'public'
    and v_visibility ->> 'basics.city' = 'public'
  ) then
    raise exception 'Name, age and city must be valid and public before enabling discovery' using errcode = '23514';
  end if;

  update public.people set is_discoverable = p_is_discoverable where id = v_profile_id;
  return jsonb_build_object(
    'is_discoverable', p_is_discoverable, 'data', v_data, 'visibility', v_visibility,
    'photos', (select coalesce(jsonb_agg(jsonb_build_object(
      'id', ph.id, 'is_public', ph.is_public, 'position', ph.position
    ) order by ph.position, ph.id), '[]'::jsonb)
    from public.profile_photos ph where ph.profile_id = v_profile_id)
  );
end;
$$;

revoke all on function private.save_my_profile_changes_impl(jsonb,jsonb,boolean,jsonb) from public, anon;
grant execute on function private.save_my_profile_changes_impl(jsonb,jsonb,boolean,jsonb) to authenticated;

create function public.save_my_profile_changes(
  p_values jsonb default '{}'::jsonb,
  p_visibility jsonb default '{}'::jsonb,
  p_is_discoverable boolean default false,
  p_photos jsonb default '[]'::jsonb
)
returns jsonb language sql security invoker
set search_path = pg_catalog
as $$ select private.save_my_profile_changes_impl(p_values, p_visibility, p_is_discoverable, p_photos); $$;

revoke all on function public.save_my_profile_changes(jsonb,jsonb,boolean,jsonb) from public, anon;
grant execute on function public.save_my_profile_changes(jsonb,jsonb,boolean,jsonb) to authenticated;
commit;