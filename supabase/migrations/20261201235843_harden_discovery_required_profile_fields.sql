-- Applied to the Incluna Supabase project as migration 20261201235843.
create or replace function private.profile_is_discoverable_impl(p_profile_id bigint)
returns boolean language sql stable security definer set search_path=pg_catalog,private
as $$
 select exists(
  select 1 from public.people p
  where p.id=p_profile_id and p.is_discoverable is true
   and char_length(btrim(coalesce(p.data->>'Name',''))) between 2 and 80
   and (p.data->>'Age') ~ '^(1[89]|[2-9][0-9]|100)$'
   and char_length(btrim(coalesce(p.data->>'City',''))) between 2 and 100
   and p.visibility->>'basics.display_name'='public'
   and p.visibility->>'basics.age'='public'
   and p.visibility->>'basics.city'='public'
 );
$$;

create or replace function private.save_my_profile_changes_impl(p_values jsonb,p_visibility jsonb,p_is_discoverable boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,private
as $$
declare v_user_id uuid:=auth.uid(); v_profile_id bigint; v_entry record; v_data jsonb; v_visibility jsonb;
begin
 if v_user_id is null or not public.account_can_write() then raise exception 'Active authenticated account required' using errcode='42501'; end if;
 if p_values is null or jsonb_typeof(p_values)<>'object' or p_visibility is null or jsonb_typeof(p_visibility)<>'object' or p_is_discoverable is null then
  raise exception 'Invalid profile changes payload' using errcode='22023';
 end if;
 select id into v_profile_id from public.people where user_id=v_user_id for update;
 if v_profile_id is null then raise exception 'Profile not found' using errcode='P0002'; end if;
 for v_entry in select key,value from jsonb_each(p_values) loop
  perform private.update_my_profile_field(v_entry.key,v_entry.value);
 end loop;
 if p_visibility<>'{}'::jsonb then perform private.update_my_visibility(p_visibility); end if;
 select data,visibility into v_data,v_visibility from public.people where id=v_profile_id;
 if p_is_discoverable and not (
  char_length(btrim(coalesce(v_data->>'Name',''))) between 2 and 80
  and (v_data->>'Age') ~ '^(1[89]|[2-9][0-9]|100)$'
  and char_length(btrim(coalesce(v_data->>'City',''))) between 2 and 100
  and v_visibility->>'basics.display_name'='public'
  and v_visibility->>'basics.age'='public'
  and v_visibility->>'basics.city'='public'
 ) then raise exception 'Name, age and city must be valid and public before enabling discovery' using errcode='23514'; end if;
 update public.people set is_discoverable=p_is_discoverable where id=v_profile_id;
 return jsonb_build_object('is_discoverable',p_is_discoverable,'data',v_data,'visibility',v_visibility);
end; $$;