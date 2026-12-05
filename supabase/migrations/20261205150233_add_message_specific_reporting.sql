alter table public.reports
  add column if not exists message_id bigint;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.reports'::regclass
      and conname = 'reports_message_id_fkey'
  ) then
    alter table public.reports
      add constraint reports_message_id_fkey
      foreign key (message_id)
      references public.messages(id)
      on delete set null;
  end if;
end
$$;

create index if not exists reports_message_id_idx
  on public.reports (message_id)
  where message_id is not null;

create or replace function public.submit_message_report(
  p_message_id bigint,
  p_reason text,
  p_details text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_reporter_id bigint;
  v_reported_id bigint;
  v_conversation_id uuid;
  v_report_id bigint;
  v_reason text;
  v_details text;
begin
  if auth.uid() is null
     or not private.account_can_write_impl()
     or not private.session_is_active_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  v_reason := pg_catalog.btrim(pg_catalog.coalesce(p_reason, ''));
  if v_reason not in (
    'spam', 'harassment', 'inappropriate_content',
    'fake_profile', 'underage', 'other'
  ) then
    raise exception 'invalid_report_reason' using errcode = '22023';
  end if;

  if p_message_id is null or p_message_id <= 0 then
    raise exception 'reported_message_required' using errcode = '22023';
  end if;

  if p_details is not null and pg_catalog.char_length(p_details) > 2000 then
    raise exception 'report_details_too_long' using errcode = '22001';
  end if;

  v_details := nullif(pg_catalog.btrim(p_details), '');
  if v_details is not null
     and pg_catalog.translate(v_details, pg_catalog.chr(9) || pg_catalog.chr(10) || pg_catalog.chr(13), '') ~ '[[:cntrl:]]' then
    raise exception 'invalid_report_details' using errcode = '22023';
  end if;

  select p.id
    into v_reporter_id
  from public.people as p
  where p.user_id = auth.uid()
  limit 1;

  if v_reporter_id is null
     or not exists (
       select 1
       from public.account_deletion_state as state
       join public.people as p on p.user_id = state.user_id
       where p.id = v_reporter_id
         and state.status = 'active'
     ) then
    raise exception 'reporter_profile_not_found' using errcode = '42501';
  end if;

  select m.sender_profile_id, m.conversation_id
    into v_reported_id, v_conversation_id
  from public.messages as m
  where m.id = p_message_id;

  if v_reported_id is null or v_conversation_id is null then
    raise exception 'reported_message_not_found' using errcode = 'P0002';
  end if;

  if v_reporter_id = v_reported_id then
    raise exception 'cannot_report_own_message' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.conversations as c
    where c.id = v_conversation_id
      and v_reporter_id in (c.participant_one_id, c.participant_two_id)
  ) then
    raise exception 'reported_message_not_available' using errcode = '42501';
  end if;

  insert into public.reports (
    reporter_id, reported_id, reason, details, message_id
  )
  values (
    v_reporter_id, v_reported_id, v_reason, v_details, p_message_id
  )
  returning id into v_report_id;

  return v_report_id;
end;
$function$;

revoke all on function public.submit_message_report(bigint, text, text) from public, anon;
grant execute on function public.submit_message_report(bigint, text, text) to authenticated;
