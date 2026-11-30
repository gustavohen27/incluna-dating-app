-- Incluna: independent photo-processing consent, revocation and publication enforcement.
-- Existing public photo metadata is made private; files are retained.
-- Consent is recorded before onboarding uploads and is independent of per-photo publication.

alter table private.consent_events
    drop constraint consent_events_consent_type_check;
alter table private.consent_events
    add constraint consent_events_consent_type_check
    check (consent_type in (
        'adult_declaration', 'terms', 'privacy',
        'gender', 'interested_in', 'religion', 'photos'
    ));

alter table private.consent_events
    drop constraint consent_events_source_check;
alter table private.consent_events
    add constraint consent_events_source_check
    check (source in ('signup', 'profile_management', 'onboarding'));

-- Fail closed for every photo that was public before the new explicit consent.
update public.profile_photos
   set is_public = false
 where is_public = true;

create or replace function private.has_active_photo_consent_impl()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, private
as $$
    select coalesce((
        select ce.granted
          from private.consent_events ce
         where ce.user_id = auth.uid()
           and ce.consent_type = 'photos'
         order by ce.id desc
         limit 1
    ), false);
$$;

revoke all on function private.has_active_photo_consent_impl()
    from public, anon, authenticated;
grant execute on function private.has_active_photo_consent_impl()
    to authenticated;

create or replace function public.has_active_photo_consent()
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog
as $$
    select private.has_active_photo_consent_impl();
$$;

revoke all on function public.has_active_photo_consent()
    from public, anon, authenticated;
grant execute on function public.has_active_photo_consent()
    to authenticated;

create or replace function private.record_profile_consent(
    p_consent_type text,
    p_granted boolean,
    p_version text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
    current_user_id uuid;
    field_name text;
    field_id text;
    profile_data jsonb;
    profile_exists boolean := false;
    source_value text := 'profile_management';
begin
    current_user_id := auth.uid();

    if current_user_id is null or not public.account_can_write() then
        raise exception 'Active authenticated account required';
    end if;

    if p_granted is null then
        raise exception 'Consent decision is required';
    end if;

    if p_consent_type = 'photos' then
        -- Serialize consent changes for this Auth identity, including before profile creation.
        perform 1
          from auth.users
         where id = current_user_id
         for update;

        if not found then
            raise exception 'Authenticated account not found';
        end if;

        perform 1
          from public.people
         where user_id = current_user_id
         for update;
        profile_exists := found;

        if p_granted then
            if nullif(trim(coalesce(p_version, '')), '') is null then
                raise exception 'Photo consent version is required';
            end if;
        else
            -- Revocation and the ledger event commit in the same transaction.
            update public.profile_photos ph
               set is_public = false
              from public.people p
             where p.id = ph.profile_id
               and p.user_id = current_user_id
               and ph.is_public = true;
        end if;

        source_value := case
            when profile_exists then 'profile_management'
            else 'onboarding'
        end;
    else
        if p_consent_type = 'gender' then
            field_name := 'Gender';
            field_id := 'basics.gender';
        elsif p_consent_type = 'interested_in' then
            field_name := 'Interested in';
            field_id := 'basics.interested_in';
        elsif p_consent_type = 'religion' then
            field_name := 'Religion';
            field_id := 'lifestyle.religion';
        else
            raise exception 'Unsupported consent type';
        end if;

        select data
          into profile_data
          from public.people
         where user_id = current_user_id
         for update;

        if not found then
            raise exception 'Profile not found';
        end if;

        if p_granted then
            if nullif(trim(coalesce(profile_data ->> field_name, '')), '') is null
               or profile_data ->> field_name = 'Don''t know'
            then
                raise exception 'A value is required for this consent';
            end if;

            if nullif(trim(coalesce(p_version, '')), '') is null then
                raise exception 'Consent version is required';
            end if;
        else
            update public.people
               set data = coalesce(data, '{}'::jsonb) - field_name,
                   visibility = coalesce(visibility, '{}'::jsonb) - field_id
             where user_id = current_user_id;
        end if;
    end if;

    insert into private.consent_events (
        user_id, consent_type, granted, policy_version, source
    )
    values (
        current_user_id,
        p_consent_type,
        p_granted,
        nullif(trim(coalesce(p_version, '')), ''),
        source_value
    );
end;
$$;

revoke all on function private.record_profile_consent(text, boolean, text)
    from public, anon, authenticated;
grant execute on function private.record_profile_consent(text, boolean, text)
    to authenticated;

create or replace function public.record_profile_consent(
    p_consent_type text,
    p_granted boolean,
    p_version text default null
)
returns void
language plpgsql
security invoker
set search_path = pg_catalog
as $$
begin
    perform private.record_profile_consent(
        p_consent_type, p_granted, p_version
    );
end;
$$;

revoke all on function public.record_profile_consent(text, boolean, text)
    from public, anon, authenticated;
grant execute on function public.record_profile_consent(text, boolean, text)
    to authenticated;

-- The owner must have a current, non-revoked photo-processing consent
-- in addition to explicitly publishing each photo.
create or replace function private.can_view_profile_photo_impl(object_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, private
as $$
    select auth.uid() is not null
    and exists (
        select 1
          from public.account_deletion_state viewer_state
         where viewer_state.user_id = auth.uid()
           and viewer_state.status = 'active'
    )
    and exists (
        select 1
          from public.profile_photos ph
          join public.people owner_profile on owner_profile.id = ph.profile_id
          join public.account_deletion_state owner_state
            on owner_state.user_id = owner_profile.user_id
           and owner_state.status = 'active'
         where ph.path = object_name
           and ph.is_public = true
           and owner_profile.user_id is not null
           and split_part(ph.path, '/', 1) = owner_profile.user_id::text
           and coalesce((
               select ce.granted
                 from private.consent_events ce
                where ce.user_id = owner_profile.user_id
                  and ce.consent_type = 'photos'
                order by ce.id desc
                limit 1
           ), false)
           and not exists (
               select 1
                 from public.people viewer_profile
                 join public.blocks b on (
                     (b.blocker_id = viewer_profile.id and b.blocked_id = owner_profile.id)
                     or
                     (b.blocked_id = viewer_profile.id and b.blocker_id = owner_profile.id)
                 )
                where viewer_profile.user_id = auth.uid()
           )
    );
$$;

revoke all on function private.can_view_profile_photo_impl(text)
    from public, anon, authenticated;
grant execute on function private.can_view_profile_photo_impl(text)
    to authenticated;

create or replace function public.can_view_profile_photo(object_name text)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog
as $$
    select private.can_view_profile_photo_impl(object_name);
$$;

revoke all on function public.can_view_profile_photo(text)
    from public, anon, authenticated;
grant execute on function public.can_view_profile_photo(text)
    to authenticated;

create or replace function private.discover_profile_photos_impl()
returns table(profile_id bigint, photo_path text)
language sql
stable
security definer
set search_path = pg_catalog, private
as $$
    select
        discovered.profile_id,
        ph.path as photo_path
    from private.discover_profiles_impl() as discovered
    join public.profile_photos as ph
      on ph.profile_id = discovered.profile_id
    join public.people as p
      on p.id = ph.profile_id
    join public.account_deletion_state owner_state
      on owner_state.user_id = p.user_id
     and owner_state.status = 'active'
    where auth.uid() is not null
      and ph.is_public = true
      and p.user_id is not null
      and split_part(ph.path, '/', 1) = p.user_id::text
      and coalesce((
          select ce.granted
            from private.consent_events ce
           where ce.user_id = p.user_id
             and ce.consent_type = 'photos'
           order by ce.id desc
           limit 1
      ), false);
$$;

revoke all on function private.discover_profile_photos_impl()
    from public, anon, authenticated;
grant execute on function private.discover_profile_photos_impl()
    to authenticated;

-- Enforce consent at the metadata and object boundaries, not only in the UI.
drop policy if exists "insert own profile photos" on public.profile_photos;
create policy "insert own profile photos"
on public.profile_photos
for insert
to authenticated
with check (
    is_public = false
    and exists (
        select 1
          from public.people p
         where p.id = profile_photos.profile_id
           and p.user_id = auth.uid()
           and split_part(profile_photos.path, '/', 1) = auth.uid()::text
    )
    and account_can_write()
    and public.has_active_photo_consent()
);

drop policy if exists "update own profile photos" on public.profile_photos;
create policy "update own profile photos"
on public.profile_photos
for update
to authenticated
using (
    exists (
        select 1
          from public.people p
         where p.id = profile_photos.profile_id
           and p.user_id = auth.uid()
           and split_part(profile_photos.path, '/', 1) = auth.uid()::text
    )
    and account_can_write()
)
with check (
    exists (
        select 1
          from public.people p
         where p.id = profile_photos.profile_id
           and p.user_id = auth.uid()
           and split_part(profile_photos.path, '/', 1) = auth.uid()::text
    )
    and account_can_write()
    and (not is_public or public.has_active_photo_consent())
);

drop policy if exists "upload own photos" on storage.objects;
create policy "upload own photos"
on storage.objects
for insert
to authenticated
with check (
    bucket_id = 'photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and account_can_write()
    and public.has_active_photo_consent()
);
