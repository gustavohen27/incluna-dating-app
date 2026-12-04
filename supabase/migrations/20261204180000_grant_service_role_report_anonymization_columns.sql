-- Allow the trusted Edge Function service role to anonymize report data
-- during account deletion without granting broad table access.
grant select (reporter_id, reported_id)
  on table public.reports
  to service_role;

grant update (details, reported_name)
  on table public.reports
  to service_role;
