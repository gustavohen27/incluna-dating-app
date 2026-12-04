# Report retention operations

**Status:** provisional operational restriction  
**Retention duration:** not approved  
**Automatic deletion:** disabled; no scheduled or automated report purge is authorized  
**Manual deletion:** do not perform routine report cleanup until the retention policy has been reviewed and approved by the project owner following legal/privacy review

This document records the current operational decision. It is not legal advice and does not establish an indefinite retention period. The absence of an approved deadline is temporary and must be resolved before public launch.

## 1. Current database behavior

The current schema uses:

- `public.reports.created_at` as the submission timestamp.
- `public.reports.reporter_id` and `reported_id` as nullable references to profiles, with `ON DELETE SET NULL`.
- `public.report_retention_holds` as a restricted administrative table for exceptional preservation holds.

Deleting either profile does not automatically delete the report. Its corresponding profile reference becomes NULL. Deleting a report cascades to its retention-hold row.

## 2. Current restriction

- Do not create a scheduled job, cron task, Edge Function, trigger, script, or other automation that deletes reports based on age.
- Do not execute routine manual cleanup or use the seven-day threshold from rollback-only tests as a real retention period.
- Do not treat the former 180-day wording in older documentation as an approved policy.
- Keep report data access restricted. Never expose report content to ordinary application users or include report details in operational logs.
- Preserve records subject to a valid legal obligation, active investigation, or other documented preservation requirement.

This restriction remains in force until the project owner approves a retention policy after legal/privacy review. Approval must specify the retention period, start point, exceptions, hold/release process, deletion method, audit trail, and recovery controls.

## 3. Administrative holds

The application roles `anon` and `authenticated` must not receive access to `public.report_retention_holds`. Do not add ordinary user-facing endpoints for creating, changing, or releasing administrative holds.

For a specific active safety investigation, an authorized administrator may create or maintain a hold through the privileged Supabase SQL Editor. Record a concise administrative reason and avoid unnecessary personal data. Release a hold only after the investigation concludes and no other preservation basis remains.

## 4. Required review before cleanup is ever enabled

Before any report deletion process is introduced:

1. Obtain legal/privacy review and explicit project-owner approval of the retention policy.
2. Reconcile the approved policy with the Terms, Privacy Policy, database behavior, and operational runbook.
3. Verify preservation obligations, active investigations, complaints, and legal holds.
4. Test backup, restore, audit logging, authorization, concurrency, and failure behavior in a controlled environment.
5. Reassess whether deletion should be manual or automated and document monitoring and rollback/recovery procedures.

Until every prerequisite is satisfied, no report purge is authorized.

## 5. Verification

The rollback-only test `tests/sql/test_report_retention_and_profile_deletion.sql` verifies hold behavior and profile deletion semantics using synthetic rows inside a transaction. Its seven-day test threshold is only a test fixture; it is not a retention policy.

Never grant `anon` or `authenticated` access to `public.report_retention_holds`. Never put service-role keys, database passwords, or access tokens in this document or source control.
