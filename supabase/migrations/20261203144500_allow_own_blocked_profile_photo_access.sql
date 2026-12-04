CREATE OR REPLACE FUNCTION private.can_view_profile_photo_impl(object_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'private'
AS $function$
 select private.session_is_active_impl()
 and exists(select 1 from public.account_deletion_state s where s.user_id=auth.uid() and s.status='active')
 and exists(
  select 1 from public.profile_photos ph
  join public.people owner_profile on owner_profile.id=ph.profile_id
  join public.account_deletion_state owner_state on owner_state.user_id=owner_profile.user_id and owner_state.status='active'
  where ph.path=object_name and ph.is_public is true and owner_profile.user_id is not null
   and split_part(ph.path,'/',1)=owner_profile.user_id::text
   and private.profile_is_discoverable_impl(owner_profile.id)
   and coalesce((select ce.granted from private.consent_events ce where ce.user_id=owner_profile.user_id and ce.consent_type='photos' order by ce.id desc limit 1),false)
   and not exists(
    select 1
    from public.people viewer_profile
    join public.blocks b on
     ((b.blocker_id=viewer_profile.id and b.blocked_id=owner_profile.id)
      or (b.blocked_id=viewer_profile.id and b.blocker_id=owner_profile.id))
    where viewer_profile.user_id=auth.uid()
      and not (
        b.blocker_id=viewer_profile.id
        and b.blocked_id=owner_profile.id
      )
   )
 );
$function$;
