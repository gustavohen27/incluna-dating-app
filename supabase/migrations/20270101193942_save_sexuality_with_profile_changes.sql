-- Save sexuality with the rest of the profile in one authenticated transaction.
-- Consent is recorded only when the owner clicks the shared Save changes button.

create or replace function private.save_my_profile_changes_with_sexuality_impl(
  p_values jsonb,
  p_visibility jsonb,
  p_is_discoverable boolean,
  p_photos jsonb,
  p_update_sexuality boolean,
  p_sexuality text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null
     or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;

  if p_update_sexuality is null then
    raise exception 'Sexuality update decision is required' using errcode = '22023';
  end if;

  if p_update_sexuality then
    if nullif(btrim(coalesce(p_sexuality, '')), '') is null then
      perform private.set_my_profile_sexuality_impl(null, false, null);
    else
      perform private.set_my_profile_sexuality_impl(
        btrim(p_sexuality),
        true,
        '2026-12-sexuality-1'
      );
    end if;
  end if;

  perform private.save_my_profile_changes_impl(
    p_values,
    p_visibility,
    p_is_discoverable,
    p_photos
  );
end;
$function$;

revoke all on function private.save_my_profile_changes_with_sexuality_impl(jsonb,jsonb,boolean,jsonb,boolean,text)
  from public, anon, authenticated;
grant execute on function private.save_my_profile_changes_with_sexuality_impl(jsonb,jsonb,boolean,jsonb,boolean,text)
  to authenticated;

create or replace function public.save_my_profile_changes_with_sexuality(
  p_values jsonb,
  p_visibility jsonb,
  p_is_discoverable boolean,
  p_photos jsonb,
  p_update_sexuality boolean,
  p_sexuality text
)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.save_my_profile_changes_with_sexuality_impl(
    p_values,
    p_visibility,
    p_is_discoverable,
    p_photos,
    p_update_sexuality,
    p_sexuality
  );
$function$;

revoke all on function public.save_my_profile_changes_with_sexuality(jsonb,jsonb,boolean,jsonb,boolean,text)
  from public, anon;
grant execute on function public.save_my_profile_changes_with_sexuality(jsonb,jsonb,boolean,jsonb,boolean,text)
  to authenticated;
