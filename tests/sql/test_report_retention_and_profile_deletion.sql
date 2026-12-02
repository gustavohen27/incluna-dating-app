-- Rollback-only verification of report retention and profile deletion semantics.
-- Safe to run against the live project: every inserted row is rolled back.

begin;

do $$
declare
  v_reporter bigint;
  v_target bigint;
  v_held_report bigint;
  v_unheld_report bigint;
  v_released_report bigint;
  v_eligible_count integer;
  v_remaining_count integer;
  v_hold_count integer;
begin
  insert into public.people (data, user_id, visibility, is_discoverable)
  values ('{}'::jsonb, null, '{}'::jsonb, false)
  returning id into v_reporter;

  insert into public.people (data, user_id, visibility, is_discoverable)
  values ('{}'::jsonb, null, '{}'::jsonb, false)
  returning id into v_target;

  insert into public.reports (reporter_id, reported_id, reason, details, created_at)
  values (v_reporter, v_target, 'Retention test held', 'rollback-only test', clock_timestamp() - interval '30 days')
  returning id into v_held_report;

  insert into public.reports (reporter_id, reported_id, reason, details, created_at)
  values (v_reporter, v_target, 'Retention test unheld', 'rollback-only test', clock_timestamp() - interval '30 days')
  returning id into v_unheld_report;

  insert into public.reports (reporter_id, reported_id, reason, details, created_at)
  values (v_reporter, v_target, 'Retention test released', 'rollback-only test', clock_timestamp() - interval '30 days')
  returning id into v_released_report;

  insert into public.report_retention_holds (report_id, active, hold_reason)
  values (v_held_report, true, 'Rollback-only active retention hold');

  insert into public.report_retention_holds (
    report_id, active, hold_reason, released_at, release_reason
  )
  values (
    v_released_report, false, 'Rollback-only released retention hold',
    clock_timestamp(), 'Rollback-only release reason'
  );

  select count(*)::integer
    into v_eligible_count
    from public.reports r
   where r.id in (v_held_report, v_unheld_report, v_released_report)
     and r.created_at < clock_timestamp() - interval '7 days'
     and not exists (
       select 1
         from public.report_retention_holds h
        where h.report_id = r.id
          and h.active
     );

  if v_eligible_count <> 2 then
    raise exception 'Expected exactly 2 eligible reports (unheld + released hold), got %', v_eligible_count;
  end if;

  delete from public.people where id = v_reporter;
  delete from public.people where id = v_target;

  select count(*)::integer
    into v_remaining_count
    from public.reports
   where id in (v_held_report, v_unheld_report, v_released_report)
     and reporter_id is null
     and reported_id is null;

  if v_remaining_count <> 3 then
    raise exception 'Expected all 3 reports to survive profile deletion with NULL profile references, got %', v_remaining_count;
  end if;

  select count(*)::integer
    into v_hold_count
    from public.report_retention_holds
   where report_id in (v_held_report, v_released_report);

  if v_hold_count <> 2 then
    raise exception 'Expected both active and released holds to survive profile deletion, got %', v_hold_count;
  end if;

  delete from public.reports where id = v_released_report;

  if exists (
    select 1 from public.report_retention_holds where report_id = v_released_report
  ) then
    raise exception 'Retention hold did not cascade when its report was deleted';
  end if;

  raise notice 'PASS: active holds exclude reports from cleanup; released holds do not; deleting either profile preserves reports and nulls both profile references; deleting a report cascades its hold.';
end;
$$;

rollback;
