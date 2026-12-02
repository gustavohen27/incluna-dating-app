create or replace function private.can_like_profile_impl(p_target_profile_id bigint)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, private
as $function$
  select
    p_target_profile_id is not null
    and private.account_can_write_impl()
    and exists (
      select 1
      from public.people viewer
      join public.people target
        on target.id = p_target_profile_id
      join public.account_deletion_state target_state
        on target_state.user_id = target.user_id
       and target_state.status = 'active'
      where viewer.user_id = auth.uid()
        and target.user_id is not null
        and target.user_id <> auth.uid()
        and private.profile_is_discoverable_impl(target.id)
        and not exists (
          select 1
          from public.blocks b
          where
            (b.blocker_id = viewer.id and b.blocked_id = target.id)
            or
            (b.blocker_id = target.id and b.blocked_id = viewer.id)
        )
    );
$function$;

revoke all on function private.can_like_profile_impl(bigint) from public;
revoke all on function private.can_like_profile_impl(bigint) from anon;
revoke all on function private.can_like_profile_impl(bigint) from authenticated;
grant execute on function private.can_like_profile_impl(bigint) to authenticated;

drop policy if exists "insert own likes" on public.likes;
create policy "insert own likes"
on public.likes
for insert
to authenticated
with check (
  from_id in (
    select p.id
    from public.people p
    where p.user_id = (select auth.uid())
  )
  and account_can_write()
  and private.can_like_profile_impl(to_id)
);
