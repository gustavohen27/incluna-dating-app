-- Structural verification for the live abuse-control boundary.
do $$
declare
  v_count integer;
begin
  select count(*) into v_count from private.abuse_rate_limit_config
  where (action='like' and max_events=60 and window_seconds=3600)
     or (action='block' and max_events=10 and window_seconds=86400)
     or (action='report' and max_events=5 and window_seconds=86400);
  if v_count <> 3 then raise exception 'Unexpected or missing abuse rate-limit defaults'; end if;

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

select action,max_events,window_seconds from private.abuse_rate_limit_config order by action;
