# Report retention operations

**Status:** operational procedure for the current development environment  
**Policy:** normal retention up to 180 days from submission; documented exception for an active safety investigation  
**Automation:** none — all cleanup is manual and must be reviewed

This document describes the current database schema after the report-retention migration. It is an operational guide, not legal advice. Do not use it as a substitute for applicable legal requirements, an incident-response plan, or a reviewed production runbook.

## 1. Current database behavior

The current schema uses:

- `public.reports.created_at` as the submission timestamp. Its default is `now()`.
- `public.reports.reporter_id` as a nullable reference to `people.id`, with `ON DELETE SET NULL`.
- `public.reports.reported_id` as a nullable reference to `people.id`, with `ON DELETE SET NULL`.
- `public.report_retention_holds` as a private administrative table for exceptional holds.

There is no `retention_until` column. The normal eligibility date is calculated as `created_at + INTERVAL '180 days'`; do not assume a stored expiry timestamp exists.

The application role `authenticated` can insert only `reporter_id`, `reported_id`, `reported_name`, `reason`, and `details` into `reports`. The database generates `id` and `created_at`. The application has no direct privileges on `report_retention_holds`.

Deleting either profile does not automatically delete the report. Its corresponding profile reference becomes NULL. Deleting a report cascades to its row in `report_retention_holds`.

## 2. Access and safety prerequisites

Perform administrative operations only through the Supabase SQL Editor using an authorized project administrator.

Before any deletion:

1. Confirm the project and environment. Never run a production cleanup while intending to work on development, or vice versa.
2. Confirm that you are using an administrator session, not the application's `authenticated` role.
3. Export a backup of the affected `reports` rows and any corresponding `report_retention_holds` rows to a location with restricted access. Treat exports as sensitive personal data.
4. Record the operator, date/time, environment, reason for the operation, and the number of rows reviewed and deleted in the project's restricted administrative/incident log. Do not copy report details into a general-purpose log.
5. Ensure no other administrator is creating or releasing retention holds during the deletion operation.
6. Review applicable legal preservation obligations, complaints, investigations, and any instruction from a competent authority. A legal hold or other mandatory preservation requirement overrides routine cleanup.

Do not share SQL Editor screenshots or exported report contents publicly. Never put Supabase service-role keys, database passwords, or access tokens in this document or in source control.

## 3. Review reports approaching or past 180 days

This is a read-only preview. It does not delete or modify anything.

```sql
SELECT
    r.id,
    r.created_at,
    r.created_at + INTERVAL '180 days' AS normal_retention_end,
    r.reporter_id IS NULL AS reporter_profile_deleted,
    r.reported_id IS NULL AS reported_profile_deleted,
    COALESCE(h.active, FALSE) AS active_investigation_hold,
    h.hold_reason
FROM public.reports AS r
LEFT JOIN public.report_retention_holds AS h
    ON h.report_id = r.id
WHERE r.created_at <= NOW() - INTERVAL '180 days'
ORDER BY r.created_at ASC, r.id ASC;
```

Interpretation:

- A report older than 180 days with no active hold is potentially eligible for deletion.
- A report with `active = TRUE` must be preserved while the investigation remains active.
- A report younger than 180 days is not eligible under the normal retention rule.
- A NULL reporter or reported profile reference does not make a report eligible by itself.
- This query is a review aid, not authorization to delete. Check legal requirements and the incident record before proceeding.

To see only reports that appear eligible under the current database rule:

```sql
SELECT
    r.id,
    r.created_at,
    r.created_at + INTERVAL '180 days' AS normal_retention_end
FROM public.reports AS r
WHERE r.created_at <= NOW() - INTERVAL '180 days'
  AND NOT EXISTS (
      SELECT 1
      FROM public.report_retention_holds AS h
      WHERE h.report_id = r.id
        AND h.active = TRUE
  )
ORDER BY r.created_at ASC, r.id ASC;
```

## 4. Place an exceptional investigation hold

Create a hold only when a specific report is connected to a real, active safety investigation and the reason is sufficiently specific. Do not use holds merely to avoid routine cleanup.

First verify the report exists and review the relevant restricted incident record:

```sql
SELECT id, created_at, reporter_id, reported_id, reason
FROM public.reports
WHERE id = 123;
```

Replace `123` with the actual report ID. Avoid copying `details` into notes or general logs unless strictly necessary.

For a report with no existing hold row:

```sql
INSERT INTO public.report_retention_holds (
    report_id,
    hold_reason
)
VALUES (
    123,
    'Active safety investigation: [brief case reference and reason].'
);
```

Use a concise case reference where possible; avoid adding unnecessary personal data. `created_at` is generated automatically. `created_by` may be NULL when the SQL Editor session does not provide an authenticated user UUID; record the operator in the restricted administrative log.

If an inactive hold row already exists for the report, do not insert a duplicate. Reactivate the existing row and replace its reason:

```sql
UPDATE public.report_retention_holds
SET
    active = TRUE,
    hold_reason = 'Active safety investigation: [brief case reference and reason].',
    created_at = NOW(),
    created_by = NULL,
    released_at = NULL,
    released_by = NULL,
    release_reason = NULL
WHERE report_id = 123
  AND active = FALSE;
```

Confirm exactly one row was affected. If zero rows were affected, inspect the current hold state before taking another action.

Verify the active hold:

```sql
SELECT report_id, active, hold_reason, created_at
FROM public.report_retention_holds
WHERE report_id = 123;
```

## 5. Release a hold after the investigation ends

Only release the hold when the investigation is actually concluded and there is no other reason to preserve the report.

```sql
UPDATE public.report_retention_holds
SET
    active = FALSE,
    released_at = NOW(),
    released_by = NULL,
    release_reason = 'Investigation concluded; exceptional retention is no longer required.'
WHERE report_id = 123
  AND active = TRUE;
```

The release reason must contain at least 10 non-space characters. Confirm exactly one row was updated, then verify:

```sql
SELECT
    report_id,
    active,
    created_at,
    released_at,
    hold_reason,
    release_reason
FROM public.report_retention_holds
WHERE report_id = 123;
```

Releasing a hold does not delete a report. If the report has already passed 180 days, it becomes eligible for the normal reviewed cleanup process, subject to legal preservation requirements.

## 6. Delete expired reports — controlled procedure

Deletion is irreversible through this procedure. A backup is required, and the candidate list must be reviewed before executing the deletion transaction.

### 6.1 Preview and approve

Run the eligible-report query in section 3. Compare every candidate against the restricted incident log and any legal preservation requirements. Export the exact candidate rows, including the related hold record if one exists, before proceeding.

If any candidate is uncertain, do not delete it. Resolve the uncertainty or preserve the report.

### 6.2 Execute a fresh, transactional eligibility check

The final operation rechecks the 180-day threshold and active holds at deletion time. It locks the hold table against concurrent administrative changes and locks each candidate report row. It returns the IDs and timestamps of reports deleted.

Run this only after the preview has been approved and the backup is confirmed. This is a destructive operation: the transaction commits as part of the same execution. The returned rows are a record of what was deleted, not an approval checkpoint before commit.

```sql
BEGIN;

-- Prevent concurrent hold creation, release, or modification during cleanup.
LOCK TABLE public.report_retention_holds
    IN SHARE ROW EXCLUSIVE MODE;

WITH candidates AS (
    SELECT r.id
    FROM public.reports AS r
    WHERE r.created_at <= NOW() - INTERVAL '180 days'
      AND NOT EXISTS (
          SELECT 1
          FROM public.report_retention_holds AS h
          WHERE h.report_id = r.id
            AND h.active = TRUE
      )
    FOR UPDATE OF r
),
deleted AS (
    DELETE FROM public.reports AS r
    USING candidates AS c
    WHERE r.id = c.id
    RETURNING r.id, r.created_at
)
SELECT id, created_at
FROM deleted
ORDER BY created_at ASC, id ASC;

COMMIT;
```

The SQL Editor executes the transaction through `COMMIT`; you cannot inspect the returned rows and then decide to roll back within this same script. Therefore, the separate preview and backup in section 6.1 are mandatory. The final statement independently rechecks eligibility and active holds, so reports that are no longer eligible will not be deleted.

If the returned set or count is unexpected, stop further cleanup, preserve the execution output, and follow the recovery procedure in section 7. Do not assume a rollback is still possible after the script has completed.

The deletion cascades to the corresponding `report_retention_holds` row. That is expected because the report itself no longer exists. The procedure does not delete unrelated reports or profiles.

### 6.3 Verify after commit

After committing, verify that the deleted IDs no longer exist:

```sql
SELECT id
FROM public.reports
WHERE id IN (/* paste the IDs returned by the deletion statement */);
```

Expected result: zero rows.

Record the operation date/time, operator, environment, approved candidate count, actual deleted count, and backup reference in the restricted administrative log. Do not retain report contents in the log.

## 7. Recovery and rollback

- Before `COMMIT`: use `ROLLBACK` in the same transaction/session if the candidate set is unexpected.
- After `COMMIT`: SQL rollback is no longer available. Recovery requires restoring the appropriate backup into a controlled recovery environment and carefully reconciling the records. Do not restore an entire production database over current data just to recover a few reports.
- Restored report rows may have foreign-key references to profiles that no longer exist. Restore only into a controlled environment and preserve NULL profile references where the original profiles were deleted.
- Storage objects are not involved in report cleanup.

## 8. Limitations and follow-up work

The current schema does not yet provide a separate, durable audit-events table for every hold creation, release, and report deletion. The hold row records its current state and last release details while the report exists, but deleting the report also deletes that hold row. The restricted administrative/incident log is therefore required for an operational record.

Before public launch, consider a separate append-only administrative audit table with tightly restricted access, recording action type, report ID, timestamp, operator identity where available, and a concise reason. Do not store unnecessary report details or duplicate sensitive content.

Also pending:

- Test report submission through the application using an authenticated test account after the column-level INSERT grant change.
- Test deleting a reporter profile and a reported profile in a controlled test environment, confirming the report remains and the corresponding foreign key becomes NULL.
- Verify backup and restore procedures.
- Review legal wording and retention obligations with a qualified professional.
- Keep automated deletion disabled until the process, audit trail, monitoring, and recovery plan have been tested.

Never grant `anon` or `authenticated` access to `public.report_retention_holds`. Do not add application endpoints that create, update, or release administrative holds.
