create table if not exists private.abuse_rate_limit_config (
  action text primary key check (action in ('like','block','report')),
  max_events integer not null check (max_events > 0),
  window_seconds integer not null check (window_seconds > 0),
  updated_at timestamptz not null default now()
);

insert into private.abuse_rate_limit_config(action,max_events,window_seconds)
values ('like',60,3600),('block',10,86400),('report',5,86400)
on conflict (action) do nothing;

create table if not exists private.abuse_rate_limit_events (
  id bigint generated always as identity primary key,
  actor_user_id uuid not null,
  action text not null check (action in ('like','block','report')),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists abuse_rate_limit_events_actor_action_time_idx
  on private.abuse_rate_limit_events(actor_user_id, action, created_at desc);

alter table private.abuse_rate_limit_config enable row level security;
alter table private.abuse_rate_limit_events enable row level security;
revoke all on private.abuse_rate_limit_config from public, anon, authenticated, service_role;
revoke all on private.abuse_rate_limit_events from public, anon, authenticated, service_role;

create or replace function private.enforce_interaction_rate_limit_impl(p_actor_profile_id bigint,p_action text)
returns void language plpgsql security definer
set search_path = pg_catalog, private, public, auth
as $$
declare v_actor uuid; v_max_events integer; v_window_seconds integer; v_count bigint;
begin
  if auth.uid() is null then return; end if;
  select p.user_id into v_actor from public.people p where p.id = p_actor_profile_id;
  if v_actor is null or v_actor <> auth.uid() then
    raise exception 'interaction_actor_mismatch' using errcode = '42501';
  end if;
  select c.max_events,c.window_seconds into v_max_events,v_window_seconds
  from private.abuse_rate_limit_config c where c.action=p_action;
  if v_max_events is null or v_window_seconds is null then
    raise exception 'interaction_rate_limit_not_configured' using errcode = '55000';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || p_action,913741));
  select count(*) into v_count from private.abuse_rate_limit_events e
  where e.actor_user_id=v_actor and e.action=p_action
    and e.created_at > clock_timestamp()-make_interval(secs=>v_window_seconds);
  if v_count >= v_max_events then
    raise exception 'interaction_rate_limit_exceeded' using errcode = 'P0001',
      detail=format('Action %s is limited to %s events per %s seconds.',p_action,v_max_events,v_window_seconds);
  end if;
  insert into private.abuse_rate_limit_events(actor_user_id,action) values(v_actor,p_action);
end;
$$;
revoke all on function private.enforce_interaction_rate_limit_impl(bigint,text) from public,anon,authenticated;
grant execute on function private.enforce_interaction_rate_limit_impl(bigint,text) to service_role;

create or replace function private.guard_like_rate_limit() returns trigger
language plpgsql security definer set search_path=pg_catalog,private,public,auth
as $$ begin perform private.enforce_interaction_rate_limit_impl(new.from_id,'like'); return new; end; $$;
create or replace function private.guard_block_rate_limit() returns trigger
language plpgsql security definer set search_path=pg_catalog,private,public,auth
as $$ begin perform private.enforce_interaction_rate_limit_impl(new.blocker_id,'block'); return new; end; $$;
create or replace function private.guard_report_rate_limit_and_size() returns trigger
language plpgsql security definer set search_path=pg_catalog,private,public,auth
as $$
begin
  if char_length(new.reason)>120 then raise exception 'report_reason_too_long' using errcode='22001'; end if;
  if new.details is not null and char_length(new.details)>2000 then raise exception 'report_details_too_long' using errcode='22001'; end if;
  if new.reported_name is not null and char_length(new.reported_name)>120 then raise exception 'report_name_too_long' using errcode='22001'; end if;
  if auth.uid() is not null then perform private.enforce_interaction_rate_limit_impl(new.reporter_id,'report'); end if;
  return new;
end;
$$;
drop trigger if exists likes_rate_limit_guard on public.likes;
create trigger likes_rate_limit_guard before insert on public.likes for each row execute function private.guard_like_rate_limit();
drop trigger if exists blocks_rate_limit_guard on public.blocks;
create trigger blocks_rate_limit_guard before insert on public.blocks for each row execute function private.guard_block_rate_limit();
drop trigger if exists reports_abuse_guard on public.reports;
create trigger reports_abuse_guard before insert on public.reports for each row execute function private.guard_report_rate_limit_and_size();
comment on table private.abuse_rate_limit_config is 'Privileged-only adjustable per-action sliding-window limits for user-generated interactions.';
comment on table private.abuse_rate_limit_events is 'Private transactional events used to enforce concurrency-safe interaction rate limits.';
