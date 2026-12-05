create or replace function private.conversation_profile_photo_path_impl(p_profile_id bigint)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select ph.path
  from public.people viewer
  join public.conversations c
    on (c.participant_one_id = viewer.id or c.participant_two_id = viewer.id)
  join public.people other
    on other.id = case
      when viewer.id = c.participant_one_id then c.participant_two_id
      else c.participant_one_id
    end
  join public.account_deletion_state other_state
    on other_state.user_id = other.user_id
   and other_state.status = 'active'
  join public.profile_photos ph
    on ph.profile_id = other.id
   and ph.is_public is true
   and pg_catalog.split_part(ph.path, '/', 1) = other.user_id::text
  where viewer.user_id = auth.uid()
    and p_profile_id is not null
    and other.id = p_profile_id
    and c.status = 'active'
    and private.can_access_conversation_impl(c.id)
    and coalesce((
      select ce.granted
      from private.consent_events ce
      where ce.user_id = other.user_id
        and ce.consent_type = 'photos'
      order by ce.id desc
      limit 1
    ), false)
  order by ph.position asc, ph.id asc
  limit 1;
$function$;

revoke all on function private.conversation_profile_photo_path_impl(bigint)
  from public, anon, authenticated;

create or replace function public.conversation_profile_photo_path(p_profile_id bigint)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select private.conversation_profile_photo_path_impl(p_profile_id);
$function$;

revoke all on function public.conversation_profile_photo_path(bigint)
  from public, anon;
grant execute on function public.conversation_profile_photo_path(bigint)
  to authenticated;
