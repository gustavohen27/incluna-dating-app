-- Run as a privileged SQL test role. All test writes are rolled back.
begin;

do $$
declare
  v_profile_id bigint;
  v_target_profile_id bigint;
  v_actor_id uuid;
  v_action text;
  v_rejected boolean;
  v_count integer;
begin
  select p.id,p.user_id into v_profile_id,v_actor_id
  from public.people p
  where p.user_id is not null
  order by p.id
  limit 1;

  if v_profile_id is null or v_actor_id is null then
    raise exception 'Test requires at least one profile linked to an Auth user';
  end if;

  perform set_config('request.jwt.claim.sub',v_actor_id::text,true);

  -- Lower limits only inside this transaction, then prove the third event is rejected.
  update private.abuse_rate_limit_config
  set max_events=2
  where action in ('like','block','report');

  foreach v_action in array array['like','block','report'] loop
    perform private.enforce_interaction_rate_limit_impl(v_profile_id,v_action);
    perform private.enforce_interaction_rate_limit_impl(v_profile_id,v_action);

    v_rejected := false;
    begin
      perform private.enforce_interaction_rate_limit_impl(v_profile_id,v_action);
    exception when raise_exception then
      if sqlerrm <> 'interaction_rate_limit_exceeded' then
        raise;
      end if;
      v_rejected := true;
    end;

    if not v_rejected then
      raise exception 'Third % event was not rejected',v_action;
    end if;

    select count(*) into v_count
    from private.abuse_rate_limit_events
    where actor_user_id=v_actor_id and action=v_action;

    if v_count <> 2 then
      raise exception 'Expected two % events, found %',v_action,v_count;
    end if;
  end loop;

  -- Exercise the real BEFORE INSERT triggers, not only the internal helper.
  select p.id into v_target_profile_id
  from public.people p
  where p.user_id is not null and p.id <> v_profile_id
  order by p.id
  limit 1;

  if v_target_profile_id is null then
    raise exception 'Test requires a second Auth-linked profile for trigger integration';
  end if;

  delete from private.abuse_rate_limit_events
  where actor_user_id=v_actor_id and action in ('like','block','report');

  insert into public.likes(from_id,to_id)
  values (v_profile_id,v_target_profile_id);
  insert into public.blocks(blocker_id,blocked_id)
  values (v_profile_id,v_target_profile_id);
  insert into public.reports(reporter_id,reported_id,reason,details)
  values (v_profile_id,v_target_profile_id,'Security integration test','rollback-only');

  foreach v_action in array array['like','block','report'] loop
    select count(*) into v_count
    from private.abuse_rate_limit_events
    where actor_user_id=v_actor_id and action=v_action;
    if v_count <> 1 then
      raise exception 'Expected one trigger-created % event, found %',v_action,v_count;
    end if;
  end loop;

  -- Oversized report content must be rejected before a rate-limit event is recorded.
  v_rejected := false;
  begin
    insert into public.reports(reporter_id,reason,details)
    values (v_profile_id,'Other',repeat('x',2001));
  exception when string_data_right_truncation then
    v_rejected := true;
  end;

  if not v_rejected then
    raise exception 'Oversized report details were not rejected';
  end if;

  -- Structural and privilege assertions.
  if not exists (select 1 from pg_trigger where tgrelid='public.likes'::regclass and tgname='likes_rate_limit_guard' and not tgisinternal)
     or not exists (select 1 from pg_trigger where tgrelid='public.blocks'::regclass and tgname='blocks_rate_limit_guard' and not tgisinternal)
     or not exists (select 1 from pg_trigger where tgrelid='public.reports'::regclass and tgname='reports_abuse_guard' and not tgisinternal) then
    raise exception 'One or more abuse-control triggers are missing';
  end if;

  if has_table_privilege('anon','private.abuse_rate_limit_events','SELECT')
     or has_table_privilege('authenticated','private.abuse_rate_limit_events','SELECT')
     or has_table_privilege('anon','private.abuse_rate_limit_config','SELECT')
     or has_table_privilege('authenticated','private.abuse_rate_limit_config','SELECT') then
    raise exception 'Application roles must not read private rate-limit state';
  end if;

  if has_function_privilege('anon','private.enforce_interaction_rate_limit_impl(bigint,text)','EXECUTE')
     or has_function_privilege('authenticated','private.enforce_interaction_rate_limit_impl(bigint,text)','EXECUTE')
     or has_function_privilege('anon','private.guard_like_rate_limit()','EXECUTE')
     or has_function_privilege('authenticated','private.guard_like_rate_limit()','EXECUTE') then
    raise exception 'Application roles must not directly execute private abuse-control functions';
  end if;
end;
$$;

rollback;
