-- Retain chat messages for six months after a conversation ends.
-- Message reports create an automatic hold until an operator explicitly releases it.
-- Released report evidence receives a further six-month retention window.

create or replace function private.create_message_report_retention_hold()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.message_id is not null then
    insert into public.report_retention_holds (
      report_id,
      active,
      hold_reason,
      created_by
    )
    values (
      new.id,
      true,
      'Message report submitted; preserve evidence during review.',
      auth.uid()
    )
    on conflict (report_id) do nothing;
  end if;

  return new;
end;
$function$;

revoke all on function private.create_message_report_retention_hold()
  from public, anon, authenticated, service_role;

drop trigger if exists reports_create_message_retention_hold on public.reports;
create trigger reports_create_message_retention_hold
after insert on public.reports
for each row
execute function private.create_message_report_retention_hold();

-- Backfill any message reports that predate this trigger. Missing hold records
-- are treated as protected by the purge routine, so this is defense in depth.
insert into public.report_retention_holds (
  report_id,
  active,
  hold_reason,
  created_by
)
select
  r.id,
  true,
  'Message report submitted; preserve evidence during review.',
  null
from public.reports as r
where r.message_id is not null
on conflict (report_id) do nothing;

create or replace function private.release_report_message_retention_hold(
  p_report_id bigint,
  p_release_reason text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_reason text := pg_catalog.btrim(pg_catalog.coalesce(p_release_reason, ''));
  v_updated integer;
begin
  if p_report_id is null or p_report_id <= 0 then
    raise exception 'invalid_report_id' using errcode = '22023';
  end if;

  if pg_catalog.char_length(v_reason) < 10
     or pg_catalog.char_length(v_reason) > 1000
     or pg_catalog.translate(
       v_reason,
       pg_catalog.chr(9) || pg_catalog.chr(10) || pg_catalog.chr(13),
       ''
     ) ~ '[[:cntrl:]]' then
    raise exception 'invalid_retention_release_reason' using errcode = '22023';
  end if;

  update public.report_retention_holds
  set active = false,
      released_at = pg_catalog.clock_timestamp(),
      released_by = auth.uid(),
      release_reason = v_reason
  where report_id = p_report_id
    and active = true;

  get diagnostics v_updated = row_count;

  if v_updated = 0 then
    raise exception 'active_message_report_retention_hold_not_found'
      using errcode = 'P0002';
  end if;

  return true;
end;
$function$;

revoke all on function private.release_report_message_retention_hold(bigint, text)
  from public, anon, authenticated, service_role;
grant execute on function private.release_report_message_retention_hold(bigint, text)
  to postgres;

create or replace function private.purge_expired_chat_messages(
  p_batch_size integer default 500
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_batch_size integer := pg_catalog.greatest(1, pg_catalog.least(pg_catalog.coalesce(p_batch_size, 500), 2000));
  v_deleted integer := 0;
begin
  with candidates as (
    select m.id
    from public.messages as m
    join public.conversations as c
      on c.id = m.conversation_id
    where c.status = 'ended'
      and c.ended_at is not null
      and c.ended_at <= pg_catalog.clock_timestamp() - interval '6 months'
      and not exists (
        select 1
        from public.reports as r
        left join public.report_retention_holds as h
          on h.report_id = r.id
        where r.message_id = m.id
          and (
            h.report_id is null
            or h.active = true
            or h.released_at is null
            or h.released_at > pg_catalog.clock_timestamp() - interval '6 months'
          )
      )
    order by m.created_at asc, m.id asc
    limit v_batch_size
    for update of m skip locked
  )
  delete from public.messages as m
  using candidates as candidate
  where m.id = candidate.id;

  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$function$;

revoke all on function private.purge_expired_chat_messages(integer)
  from public, anon, authenticated, service_role;
grant execute on function private.purge_expired_chat_messages(integer)
  to postgres;

-- Supabase Cron is available for this project but was not yet enabled.
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

do $schedule$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid
    from cron.job
    where jobname = 'incluna-chat-message-retention'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'incluna-chat-message-retention',
    '30 3 * * *',
    'select private.purge_expired_chat_messages(500);'
  );
end;
$schedule$;
