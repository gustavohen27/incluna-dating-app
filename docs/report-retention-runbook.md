# Report retention operations

## Current policy status

Incluna does not yet have an approved report-retention duration. The project owner has decided to keep report records without automatic deletion until legal/privacy review is completed. No scheduled or automated purge is authorized. Do not invent a retention period, do not perform routine manual cleanup, and do not run a purge based on the seven-day threshold used in the rollback-only test. That threshold exists only to exercise the eligibility predicate.

Any future cleanup requires explicit project-owner approval after legal/privacy review, a reconciled policy, and tested preservation, audit, backup, and recovery procedures. Active rows in `public.report_retention_holds` must remain excluded from any future cleanup.

## What profile deletion does

- Deleting either profile preserves the report.
- `reporter_id` and/or `reported_id` become `NULL` through their `ON DELETE SET NULL` foreign keys.
- A retention hold remains attached to its report while the report exists.
- Deleting a report cascades to its retention-hold row.
- Released holds (`active = false`) do not prevent report cleanup; active holds (`active = true`) do.

Do not expose report content to ordinary application users or include report details in operational logs.

## Manual cleanup procedure (privileged SQL Editor only)

Run this only after a retention duration and exact cutoff timestamp have been approved. Use the Supabase Dashboard SQL Editor with a privileged database role. Never put a service-role key in the frontend or a local script.

1. Replace the example timestamp below with the exact approved cutoff. The cutoff must be in the past.
2. Preview only aggregate information; do not select report reasons or details.

```sql
select
  count(*)::bigint as eligible_report_count,
  min(r.created_at) as oldest_eligible_created_at,
  max(r.created_at) as newest_eligible_created_at
from public.reports r
where r.created_at < timestamptz 'REPLACE_WITH_APPROVED_CUTOFF'
  and not exists (
    select 1
    from public.report_retention_holds h
    where h.report_id = r.id
      and h.active = true
  );
```

3. Review the aggregate result and the approved cutoff. If the result is unexpected, stop. Otherwise delete a small batch. The serializable transaction makes a concurrent hold/cleanup conflict fail closed; if PostgreSQL reports a serialization failure, roll back and retry after reviewing the state.

```sql
begin isolation level serializable;

with candidates as (
  select r.id
  from public.reports r
  where r.created_at < timestamptz 'REPLACE_WITH_APPROVED_CUTOFF'
    and not exists (
      select 1
      from public.report_retention_holds h
      where h.report_id = r.id
        and h.active = true
    )
  order by r.created_at, r.id
  limit 100
  for update of r skip locked
)
delete from public.reports r
using candidates c
where r.id = c.id
returning r.id;

commit;
```

4. Record the cutoff, operator, timestamp, and number of deleted report IDs in the restricted operational change log. Do not record report text or personal details.
5. Repeat in batches only while the approved policy allows it. Do not create a scheduled purge until the retention duration, exception process, and monitoring have been formally decided.

If the approved policy requires preserving a report, create or maintain an active row in `public.report_retention_holds` before cleanup. `hold_reason` must be a meaningful administrative justification. Release a hold only with a documented reason.

## Verification

The rollback-only test `tests/sql/test_report_retention_and_profile_deletion.sql` verifies that active holds exclude reports, released holds do not, profile deletion preserves reports and nulls profile references, and deleting a report cascades to its hold. The test inserts synthetic rows inside a transaction and rolls everything back.
