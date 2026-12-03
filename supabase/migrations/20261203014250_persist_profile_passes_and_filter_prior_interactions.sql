-- Persistent pass history and safe profile-action RPCs.
create table private.profile_passes (
  passer_id bigint not null references public.people(id) on delete cascade,
  passed_id bigint not null references public.people(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  constraint profile_passes_pkey primary key (passer_id, passed_id),
  constraint profile_passes_no_self check (passer_id <> passed_id)
);

create index profile_passes_passed_id_idx on private.profile_passes (passed_id);

alter table private.profile_passes enable row level security;
revoke all on table private.profile_passes from public, anon, authenticated;

alter table private.abuse_rate_limit_config
  drop constraint abuse_rate_limit_config_action_check;
alter table private.abuse_rate_limit_config
  add constraint abuse_rate_limit_config_action_check
  check (action = any (array['like'::text, 'block'::text, 'report'::text, 'pass'::text]));

insert into private.abuse_rate_limit_config(action, max_events, window_seconds)
values ('pass', 300, 86400)
on conflict (action) do update
set max_events = excluded.max_events,
    window_seconds = excluded.window_seconds,
    updated_at = clock_timestamp();

create or replace function private.guard_profile_pass_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform private.enforce_interaction_rate_limit_impl(new.passer_id, 'pass');
  return new;
end;
$function$;

revoke all on function private.guard_profile_pass_rate_limit() from public, anon, authenticated;

create trigger profile_passes_rate_limit
before insert on private.profile_passes
for each row execute function private.guard_profile_pass_rate_limit();

create or replace function private.pass_profile_impl(p_target_profile_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_viewer_profile_id bigint;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select p.id into v_viewer_profile_id
  from public.people p
  where p.user_id = auth.uid();

  if v_viewer_profile_id is null
     or p_target_profile_id is null
     or p_target_profile_id = v_viewer_profile_id
     or not private.can_like_profile_impl(p_target_profile_id) then
    raise exception 'profile_not_available_to_pass' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.likes l
    where l.from_id = v_viewer_profile_id
      and l.to_id = p_target_profile_id
  ) then
    raise exception 'profile_already_liked' using errcode = '23505';
  end if;

  insert into private.profile_passes(passer_id, passed_id)
  values (v_viewer_profile_id, p_target_profile_id)
  on conflict (passer_id, passed_id) do nothing;
end;
$function$;

create or replace function private.list_passed_profiles_impl()
returns table(profile_id bigint, public_data jsonb, passed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $function$
  select candidate.profile_id, candidate.public_data, pp.created_at
  from public.people viewer
  join private.profile_passes pp on pp.passer_id = viewer.id
  join private.discover_profiles_impl() candidate on candidate.profile_id = pp.passed_id
  where viewer.user_id = auth.uid()
  order by pp.created_at desc, candidate.profile_id;
$function$;

create or replace function private.restore_passed_profile_impl(p_target_profile_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_viewer_profile_id bigint;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select p.id into v_viewer_profile_id
  from public.people p
  where p.user_id = auth.uid();

  if v_viewer_profile_id is null or p_target_profile_id is null then
    raise exception 'profile_not_found' using errcode = '22023';
  end if;

  delete from private.profile_passes
  where passer_id = v_viewer_profile_id
    and passed_id = p_target_profile_id;
end;
$function$;

create or replace function private.like_passed_profile_impl(p_target_profile_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_viewer_profile_id bigint;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select p.id into v_viewer_profile_id
  from public.people p
  where p.user_id = auth.uid();

  if v_viewer_profile_id is null
     or p_target_profile_id is null
     or p_target_profile_id = v_viewer_profile_id
     or not exists (
       select 1 from private.profile_passes pp
       where pp.passer_id = v_viewer_profile_id
         and pp.passed_id = p_target_profile_id
     )
     or not private.can_like_profile_impl(p_target_profile_id) then
    raise exception 'passed_profile_not_available_to_like' using errcode = '42501';
  end if;

  insert into public.likes(from_id, to_id)
  values (v_viewer_profile_id, p_target_profile_id)
  on conflict (from_id, to_id) do nothing;

  delete from private.profile_passes
  where passer_id = v_viewer_profile_id
    and passed_id = p_target_profile_id;
end;
$function$;

create or replace function private.remove_matching_pass_after_like()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  delete from private.profile_passes
  where passer_id = new.from_id
    and passed_id = new.to_id;
  return new;
end;
$function$;

revoke all on function private.remove_matching_pass_after_like() from public, anon, authenticated;

create trigger likes_remove_matching_pass
after insert on public.likes
for each row execute function private.remove_matching_pass_after_like();

create or replace function private.profile_has_prior_interaction_impl(p_target_profile_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select case
    when auth.uid() is null then true
    when not exists (
      select 1 from public.people viewer
      where viewer.user_id = auth.uid()
    ) then true
    else exists (
      select 1
      from public.people viewer
      where viewer.user_id = auth.uid()
        and (
          exists (
            select 1 from public.likes l
            where l.from_id = viewer.id
              and l.to_id = p_target_profile_id
          )
          or exists (
            select 1 from private.profile_passes pp
            where pp.passer_id = viewer.id
              and pp.passed_id = p_target_profile_id
          )
        )
    )
  end;
$function$;

revoke all on function private.pass_profile_impl(bigint) from public, anon, authenticated;
revoke all on function private.list_passed_profiles_impl() from public, anon, authenticated;
revoke all on function private.restore_passed_profile_impl(bigint) from public, anon, authenticated;
revoke all on function private.like_passed_profile_impl(bigint) from public, anon, authenticated;
revoke all on function private.profile_has_prior_interaction_impl(bigint) from public, anon, authenticated;

grant execute on function private.pass_profile_impl(bigint) to authenticated;
grant execute on function private.list_passed_profiles_impl() to authenticated;
grant execute on function private.restore_passed_profile_impl(bigint) to authenticated;
grant execute on function private.like_passed_profile_impl(bigint) to authenticated;
grant execute on function private.profile_has_prior_interaction_impl(bigint) to authenticated;

create or replace function public.pass_profile(p_target_profile_id bigint)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.pass_profile_impl(p_target_profile_id);
$function$;

create or replace function public.list_passed_profiles()
returns table(profile_id bigint, public_data jsonb, passed_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from private.list_passed_profiles_impl();
$function$;

create or replace function public.restore_passed_profile(p_target_profile_id bigint)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.restore_passed_profile_impl(p_target_profile_id);
$function$;

create or replace function public.like_passed_profile(p_target_profile_id bigint)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.like_passed_profile_impl(p_target_profile_id);
$function$;

revoke all on function public.pass_profile(bigint) from public, anon;
revoke all on function public.list_passed_profiles() from public, anon;
revoke all on function public.restore_passed_profile(bigint) from public, anon;
revoke all on function public.like_passed_profile(bigint) from public, anon;

grant execute on function public.pass_profile(bigint) to authenticated;
grant execute on function public.list_passed_profiles() to authenticated;
grant execute on function public.restore_passed_profile(bigint) to authenticated;
grant execute on function public.like_passed_profile(bigint) to authenticated;

create or replace function public.discover_profiles()
returns table(profile_id bigint, public_data jsonb)
language sql
stable
set search_path = 'pg_catalog'
as $function$
  select d.profile_id, d.public_data
  from private.discover_profiles_impl() as d
  where not private.profile_has_prior_interaction_impl(d.profile_id);
$function$;

create or replace function public.discover_profiles_filtered(p_filters jsonb default '{}'::jsonb)
returns table(profile_id bigint, public_data jsonb)
language sql
stable
set search_path = 'pg_catalog'
as $function$
  select d.profile_id, d.public_data
  from private.discover_profiles_filtered_impl(p_filters, 'friendship') as d
  where not private.profile_has_prior_interaction_impl(d.profile_id);
$function$;

notify pgrst, 'reload schema';
