-- Immediately revoke application-level reads and report creation when
-- an authenticated account enters the deleting state.
-- The account_can_write() SECURITY DEFINER helper checks the internal
-- account_deletion_state table without exposing it to the application role.

drop policy if exists "read own profile" on public.people;
create policy "read own profile"
on public.people
for select
to authenticated
using (
  user_id = (select auth.uid())
  and public.account_can_write()
);

drop policy if exists "read own profile photos" on public.profile_photos;
create policy "read own profile photos"
on public.profile_photos
for select
to authenticated
using (
  exists (
    select 1
    from public.people p
    where p.id = profile_photos.profile_id
      and p.user_id = (select auth.uid())
  )
  and public.account_can_write()
);

drop policy if exists "read own likes" on public.likes;
create policy "read own likes"
on public.likes
for select
to authenticated
using (
  (
    from_id in (
      select p.id from public.people p
      where p.user_id = (select auth.uid())
    )
    or
    to_id in (
      select p.id from public.people p
      where p.user_id = (select auth.uid())
    )
  )
  and public.account_can_write()
);

drop policy if exists "read own blocks" on public.blocks;
create policy "read own blocks"
on public.blocks
for select
to authenticated
using (
  blocker_id in (
    select p.id from public.people p
    where p.user_id = (select auth.uid())
  )
  and public.account_can_write()
);

drop policy if exists "insert own reports" on public.reports;
create policy "insert own reports"
on public.reports
for insert
to authenticated
with check (
  reporter_id in (
    select p.id from public.people p
    where p.user_id = (select auth.uid())
  )
  and public.account_can_write()
);

drop policy if exists "read own reports" on public.reports;
create policy "read own reports"
on public.reports
for select
to authenticated
using (
  reporter_id in (
    select p.id from public.people p
    where p.user_id = (select auth.uid())
  )
  and public.account_can_write()
);

drop policy if exists "read own photos" on storage.objects;
create policy "read own photos"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and public.account_can_write()
);
