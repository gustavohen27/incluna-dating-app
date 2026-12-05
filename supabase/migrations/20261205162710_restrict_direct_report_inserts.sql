revoke insert on table public.reports from authenticated;
revoke insert (
  reporter_id,
  reported_id,
  reported_name,
  reason,
  details
) on table public.reports from authenticated;

drop policy if exists "insert own reports" on public.reports;
