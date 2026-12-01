-- Atomically promote one of the current user's profile photos.
-- The first photo in the gallery (lowest position, then lowest id) is primary.
create or replace function public.set_my_primary_profile_photo(p_photo_id bigint)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_profile_id bigint;
  v_selected_id bigint;
  v_selected_position integer;
  v_primary_id bigint;
  v_primary_position integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required'
      using errcode = '42501';
  end if;

  if not public.account_can_write() then
    raise exception 'Account is not allowed to write'
      using errcode = '42501';
  end if;

  -- Serialize primary-photo changes for this profile.
  select p.id
    into v_profile_id
    from public.people as p
   where p.user_id = (select auth.uid())
   for update;

  if v_profile_id is null then
    raise exception 'Profile not found'
      using errcode = 'P0002';
  end if;

  select pp.id, pp."position"
    into v_selected_id, v_selected_position
    from public.profile_photos as pp
   where pp.id = p_photo_id
     and pp.profile_id = v_profile_id
   for update;

  if v_selected_id is null then
    raise exception 'Photo not found'
      using errcode = 'P0002';
  end if;

  select pp.id, pp."position"
    into v_primary_id, v_primary_position
    from public.profile_photos as pp
   where pp.profile_id = v_profile_id
   order by pp."position" asc, pp.id asc
   limit 1
   for update;

  if v_primary_id is null then
    raise exception 'Primary photo not found'
      using errcode = 'P0002';
  end if;

  if v_selected_id = v_primary_id then
    return;
  end if;

  update public.profile_photos as pp
     set "position" = case
       when pp.id = v_selected_id then v_primary_position
       when pp.id = v_primary_id then v_selected_position
       else pp."position"
     end
   where pp.profile_id = v_profile_id
     and pp.id in (v_selected_id, v_primary_id);
end;
$function$;

revoke all on function public.set_my_primary_profile_photo(bigint) from public;
revoke all on function public.set_my_primary_profile_photo(bigint) from anon;
grant execute on function public.set_my_primary_profile_photo(bigint) to authenticated;
;
