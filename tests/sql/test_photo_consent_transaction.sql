-- Photo consent ledger and publication RLS smoke test.
-- Run as a privileged role in the Supabase SQL Editor.
-- Uses only the disposable visitor account teste7@gmail.com.
-- All test changes are inside one transaction and are rolled back.
-- No Storage object is uploaded, downloaded, or deleted.

begin;
set local role authenticated;
select set_config(
    'request.jwt.claim.sub',
    'db7d3a1d-2961-4828-a925-846de0936a6a',
    true
);

do $test$
declare
    target_photo_id bigint;
    target_photo_path text;
    denied boolean := false;
    affected integer;
begin
    if not public.account_can_write() then
        raise exception 'Disposable test account is not active';
    end if;

    if public.has_active_photo_consent() then
        raise exception 'Expected no prior photo consent for the fixture';
    end if;

    select ph.id, ph.path
      into target_photo_id, target_photo_path
      from public.profile_photos ph
      join public.people p on p.id = ph.profile_id
     where p.user_id = auth.uid()
     order by ph.id
     limit 1;

    if target_photo_id is null then
        raise exception 'No owned photo metadata found for the fixture';
    end if;

    -- Publication must fail without an active consent event.
    begin
        update public.profile_photos
           set is_public = true
         where id = target_photo_id;
        get diagnostics affected = row_count;
        if affected > 0 then
            raise exception 'SECURITY FAILURE: publication succeeded without consent';
        end if;
    exception
        when insufficient_privilege then
            denied := true;
    end;

    if not denied then
        raise exception 'Expected RLS to reject publication without photo consent';
    end if;

    -- Grant consent, publish one photo, and verify the visibility helper.
    perform public.record_profile_consent('photos', true, 'test-rollback-only');
    if not public.has_active_photo_consent() then
        raise exception 'Photo consent grant was not recognized';
    end if;

    update public.profile_photos
       set is_public = true
     where id = target_photo_id;

    if not public.can_view_profile_photo(target_photo_path) then
        raise exception 'Photo was not authorized after grant and publication';
    end if;

    -- Revocation must privatize metadata and deny future authorization.
    perform public.record_profile_consent('photos', false, null);

    if public.has_active_photo_consent() then
        raise exception 'Photo consent remained active after revocation';
    end if;
    if public.can_view_profile_photo(target_photo_path) then
        raise exception 'Photo remained visible after revocation';
    end if;
    if exists (
        select 1
          from public.profile_photos
         where id = target_photo_id
           and is_public
    ) then
        raise exception 'Revocation did not privatize the photo';
    end if;
end;
$test$;

rollback;
