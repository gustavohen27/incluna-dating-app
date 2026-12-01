-- Approved and applied as migration 20261201235702; retained here as a review/reference copy.
-- Incluna: global discoverability, atomic profile save, and stable photo ordering.
-- Existing profile data remains private by default because is_discoverable defaults to false.

begin;

alter table public.people
  add column if not exists is_discoverable boolean not null default false;

create or replace function private.profile_is_discoverable_impl(p_profile_id bigint)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, private
as $$
  select exists (
    select 1
    from public.people p
    where p.id = p_profile_id
      and p.is_discoverable is true
      and nullif(btrim(p.data ->> 'Name'), '') is not null
      and (p.data ->> 'Age') ~ '^[0-9]+$'
      and (p.data ->> 'Age')::integer between 18 and 100
      and nullif(btrim(p.data ->> 'City'), '') is not null
      and p.visibility ->> 'basics.display_name' = 'public'
      and p.visibility ->> 'basics.age' = 'public'
      and p.visibility ->> 'basics.city' = 'public'
  );
$$;

revoke all on function private.profile_is_discoverable_impl(bigint) from public, anon;
grant execute on function private.profile_is_discoverable_impl(bigint) to authenticated;

create or replace function private.save_my_profile_changes_impl(
  p_values jsonb,
  p_visibility jsonb,
  p_is_discoverable boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile_id bigint;
  v_entry record;
  v_data jsonb;
  v_visibility jsonb;
begin
  if v_user_id is null or not public.account_can_write() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;

  if p_values is null or jsonb_typeof(p_values) <> 'object'
     or p_visibility is null or jsonb_typeof(p_visibility) <> 'object'
     or p_is_discoverable is null then
    raise exception 'Invalid profile changes payload' using errcode = '22023';
  end if;

  select id into v_profile_id
  from public.people
  where user_id = v_user_id
  for update;

  if v_profile_id is null then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  -- Reuse the existing field-level validators and visibility/consent checks.
  for v_entry in select key, value from jsonb_each(p_values)
  loop
    perform private.update_my_profile_field(v_entry.key, v_entry.value);
  end loop;

  if p_visibility <> '{}'::jsonb then
    perform private.update_my_visibility(p_visibility);
  end if;

  select data, visibility into v_data, v_visibility
  from public.people
  where id = v_profile_id;

  if p_is_discoverable and not (
    nullif(btrim(v_data ->> 'Name'), '') is not null
    and (v_data ->> 'Age') ~ '^[0-9]+$'
    and (v_data ->> 'Age')::integer between 18 and 100
    and nullif(btrim(v_data ->> 'City'), '') is not null
    and v_visibility ->> 'basics.display_name' = 'public'
    and v_visibility ->> 'basics.age' = 'public'
    and v_visibility ->> 'basics.city' = 'public'
  ) then
    raise exception 'Name, age and city must be valid and public before enabling discovery'
      using errcode = '23514';
  end if;

  update public.people
  set is_discoverable = p_is_discoverable
  where id = v_profile_id;

  return jsonb_build_object(
    'is_discoverable', p_is_discoverable,
    'data', v_data,
    'visibility', v_visibility
  );
end;
$$;

revoke all on function private.save_my_profile_changes_impl(jsonb,jsonb,boolean) from public, anon;
grant execute on function private.save_my_profile_changes_impl(jsonb,jsonb,boolean) to authenticated;

create or replace function public.save_my_profile_changes(
  p_values jsonb default '{}'::jsonb,
  p_visibility jsonb default '{}'::jsonb,
  p_is_discoverable boolean default false
)
returns jsonb
language sql
security invoker
set search_path = pg_catalog
as $$
  select private.save_my_profile_changes_impl(p_values, p_visibility, p_is_discoverable);
$$;

revoke all on function public.save_my_profile_changes(jsonb,jsonb,boolean) from public, anon;
grant execute on function public.save_my_profile_changes(jsonb,jsonb,boolean) to authenticated;

-- Keep both legacy discovery entry points safe, including the filtered one.
create or replace function public.discover_profiles()
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security invoker
set search_path = pg_catalog
as $$
  select d.profile_id, d.public_data
  from private.discover_profiles_impl() d
  where private.profile_is_discoverable_impl(d.profile_id);
$$;

create or replace function public.discover_profiles_filtered(
  p_filters jsonb default '{}'::jsonb,
  p_mode text default 'friendship'
)
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security invoker
set search_path = pg_catalog
as $$
  select d.profile_id, d.public_data
  from private.discover_profiles_filtered_impl(p_filters, p_mode) d
  where private.profile_is_discoverable_impl(d.profile_id);
$$;

-- Return photo position so clients can deterministically show the primary photo first.
drop function if exists public.discover_profile_photos();
drop function if exists private.discover_profile_photos_impl();

create function private.discover_profile_photos_impl()
returns table(profile_id bigint, photo_path text, photo_position integer)
language sql
stable
security definer
set search_path = pg_catalog, private
as $$
  select discovered.profile_id, ph.path, ph.position
  from private.discover_profiles_impl() discovered
  join public.profile_photos ph on ph.profile_id = discovered.profile_id
  join public.people p on p.id = ph.profile_id
  join public.account_deletion_state owner_state
    on owner_state.user_id = p.user_id and owner_state.status = 'active'
  where auth.uid() is not null
    and private.profile_is_discoverable_impl(discovered.profile_id)
    and ph.is_public is true
    and p.user_id is not null
    and split_part(ph.path, '/', 1) = p.user_id::text
    and coalesce((
      select ce.granted
      from private.consent_events ce
      where ce.user_id = p.user_id and ce.consent_type = 'photos'
      order by ce.id desc
      limit 1
    ), false)
  order by ph.position asc, ph.id asc;
$$;

revoke all on function private.discover_profile_photos_impl() from public, anon;
grant execute on function private.discover_profile_photos_impl() to authenticated;

create function public.discover_profile_photos()
returns table(profile_id bigint, photo_path text, position integer)
language sql
stable
security invoker
set search_path = pg_catalog
as $$
  select * from private.discover_profile_photos_impl();
$$;

revoke all on function public.discover_profile_photos() from public, anon;
grant execute on function public.discover_profile_photos() to authenticated;

-- A public photo must also belong to a globally discoverable profile.
create or replace function private.can_view_profile_photo_impl(object_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, private
as $$
  select private.session_is_active_impl()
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
        and private.profile_is_discoverable_impl(owner_profile.id)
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

revoke all on function private.can_view_profile_photo_impl(text) from public, anon, authenticated;
grant execute on function private.can_view_profile_photo_impl(text) to authenticated;

commit;
