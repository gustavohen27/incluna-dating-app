create or replace function private.enforce_interaction_rate_limit_impl(p_actor_profile_id bigint,p_action text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, private, public, auth
as $$
declare
  v_actor uuid;
  v_max_events integer;
  v_window_seconds integer;
  v_cutoff timestamptz;
  v_count bigint;
begin
  if auth.uid() is null then
    return;
  end if;

  select p.user_id into v_actor
  from public.people p
  where p.id = p_actor_profile_id;

  if v_actor is null or v_actor <> auth.uid() then
    raise exception 'interaction_actor_mismatch' using errcode = '42501';
  end if;

  select c.max_events, c.window_seconds
  into v_max_events, v_window_seconds
  from private.abuse_rate_limit_config c
  where c.action = p_action;

  if v_max_events is null or v_window_seconds is null then
    raise exception 'interaction_rate_limit_not_configured' using errcode = '55000';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(v_actor::text || ':' || p_action, 913741)
  );

  v_cutoff := clock_timestamp() - make_interval(secs => v_window_seconds);

  -- Remove only this account/action's expired events while holding the same
  -- advisory lock used for counting and inserting, preserving concurrency safety.
  delete from private.abuse_rate_limit_events e
  where e.actor_user_id = v_actor
    and e.action = p_action
    and e.created_at <= v_cutoff;

  select count(*) into v_count
  from private.abuse_rate_limit_events e
  where e.actor_user_id = v_actor
    and e.action = p_action
    and e.created_at > v_cutoff;

  if v_count >= v_max_events then
    raise exception 'interaction_rate_limit_exceeded'
      using errcode = 'P0001',
      detail = format(
        'Action %s is limited to %s events per %s seconds.',
        p_action, v_max_events, v_window_seconds
      );
  end if;

  insert into private.abuse_rate_limit_events(actor_user_id, action)
  values (v_actor, p_action);
end;
$$;

revoke all on function private.enforce_interaction_rate_limit_impl(bigint,text) from public, anon, authenticated;
grant execute on function private.enforce_interaction_rate_limit_impl(bigint,text) to service_role;
