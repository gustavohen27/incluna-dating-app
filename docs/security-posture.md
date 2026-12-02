# Incluna security posture

Last reviewed: 2026-12-02  
Supabase project: `jgxkfuwucshbvfbexrtl`  
Working branch: `security/profile-photo-integration`

## Enforced controls

- User-owned application tables use row-level security. Anonymous direct reads of `public.people` are denied.
- Authenticated users can read their own `people` row, but direct `INSERT`, `UPDATE`, and `DELETE` privileges on `public.people` are revoked.
- Profile creation uses `public.create_my_profile`, which checks the authenticated active session, validates onboarding fields, and always initializes field visibility as private with discovery disabled.
- Profile edits and visibility changes use validated RPCs rather than direct table writes.
- The `photos` Storage bucket is private. Object policies limit upload, read, and delete to the account owner or the separately authorized published-photo flow.
- Photo reads re-check the current session, profile discoverability, consent, block relationships, and Storage authorization. Responses are not cacheable.
- Photo uploads are same-origin, size-bounded, normalized, consent-gated, and limited to six photos by backend constraints.
- Login and signup errors use generic responses for invalid credentials, unconfirmed accounts, and already-registered email addresses to reduce account enumeration.
- Account deletion uses an authenticated Edge Function with JWT verification, validates the current Auth session against `auth.sessions`, and uses a pinned Supabase SDK dependency.
- Account deletion first claims a per-account worker lease under the account-state row, using a unique attempt token and a ten-minute expiry. A concurrent request receives HTTP 409 instead of entering cleanup; expired leases can be reclaimed after a crashed invocation. The worker renews and verifies its fencing token before each destructive stage/batch. The same account-state row lock serializes photo uploads against deletion.
- `people` and `account_deletion_state` reference `auth.users` with `ON DELETE CASCADE`; profile photos, likes, and blocks cascade from profile deletion. Reports preserve their records but set deleted profile references to NULL.
- Security response headers are configured for the Next.js frontend.
- `likes` and `blocks` have RLS enabled. Inserts are restricted to the authenticated profile owner; reads are limited to interactions involving the current user's profile; deletes are limited to interactions initiated by the current user.
- Database constraints reject self-likes and self-blocks (`likes_no_self_like`, `blocks_no_self_block`).
- Direct `likes` INSERTs additionally pass through `private.can_like_profile_impl`, which requires the target profile to be discoverable, owned by a different active account, and not blocked in either direction.
- Likes, blocks, and reports now have database-side sliding-window abuse limits. Defaults are 60 likes/hour, 10 blocks/24 hours, and 5 reports/24 hours. Limits are stored in a private configuration table and can be adjusted by privileged database operators without frontend changes.
- Rate-limit events are written transactionally and serialized per account/action with transaction-scoped advisory locks, so concurrent requests cannot race past a limit. Failed inserts roll back their event entry.
- The private rate-limit configuration and event tables have RLS enabled and no application-role grants. Trigger functions use fixed search paths and cannot be directly executed by anon/authenticated roles.
- Report submissions are capped at 120 characters for `reason`, 2,000 for `details`, and 120 for `reported_name`. Existing report rows were checked before enabling these caps; none exceeded them.
- The public consent RPC is a `SECURITY INVOKER` wrapper with a fixed search path. It delegates to a private-schema `SECURITY DEFINER` implementation; execution of that implementation is granted only to `authenticated`, and revoked from `PUBLIC` and `anon`.
- `public.reports` has authenticated column-level INSERT grants only for `reporter_id`, `reported_id`, `reported_name`, `reason`, and `details`; its RLS policy requires `reporter_id` to belong to the current user and an active account. Authenticated SELECT is similarly limited to the reporter's own reports.
- `public.report_retention_holds` has no application-role policies or grants; it remains an administrative-only table. Report/profile foreign keys use `ON DELETE SET NULL`, and hold rows cascade when their report is deleted.
- Auth user creation requires all signup consent flags and the exact terms/privacy version `2026-12-draft-2`; photo consent grants use `2026-11-photo-1`.

## Verification performed

- Anonymous direct SELECT on `public.people` is denied by database privileges.
- A fresh catalog audit found no ordinary tables or partitioned tables in the exposed `public` schema with RLS disabled. The three `SECURITY DEFINER` functions remaining in `public` are trigger-returning functions only; their EXECUTE privilege is revoked from `PUBLIC`, `anon`, and `authenticated`. All application-facing `SECURITY DEFINER` routines inspected for this pass are in the non-exposed `private` schema and use an explicit restricted search path.
- The live `reports` SELECT policy restricts rows to reports whose `reporter_id` belongs to the caller's authenticated `people.user_id`; the table grants authenticated users SELECT only. The cross-user HTTP/JWT denial test remains pending, so this is a database-policy inspection rather than an end-to-end verification.
- The security integration script now reads the account password through a hidden terminal prompt and refuses non-interactive input rather than echoing the password.
- Anonymous access to `storage.objects` returned no rows while privileged inventory confirmed private objects exist.
- Authenticated direct `INSERT`, `UPDATE`, and `DELETE` privileges on `public.people` are absent.
- The validated profile-creation RPC was exercised with a disposable test account. It created a profile with empty visibility and discovery disabled; the temporary profile was then removed.
- SQL tests cover profile write privileges, self-interaction constraints, consent RPC privileges, consent version allowlists, and like target eligibility.
- Migrations `20261202171541_add_interaction_abuse_rate_limits` and `20261202171548_restrict_abuse_guard_function_execution` were applied. Live verification confirmed all three triggers, configured thresholds, private table access restrictions, fixed search paths, SECURITY DEFINER trigger functions, and denied direct execution by anon/authenticated roles. The complete rollback-only SQL test `tests/sql/test_interaction_abuse_rate_limits.sql` passed, including two accepted events followed by a rejected third event for each action, actual INSERTs through the likes/blocks/reports triggers, report-length rejection, and privilege assertions.
- A rollback-only SQL smoke test confirmed that a second worker cannot replace an unexpired lease and that an expired lease can be reclaimed. The test rolled back all state changes.
- Added `.github/workflows/delete-account-tests.yml` to run the Deno deletion, storage-inventory, and lock-retry tests with type checking on pushes and pull requests. The GitHub workflow-run lookup did not return a run for the commits checked, so CI execution is not yet confirmed.
- After the real end-to-end deletion test below, the live database had two `active` deletion-state rows, zero accounts stuck in `deleting`, and one remaining profile. Recheck counts before future operational decisions.
- The three deletion test files were executed locally with Deno by the project owner: `account_deletion_test.ts` passed 17/17, `storage_inventory_test.ts` passed 6/6, and `deletion_lock_test.ts` passed 3/3 (26 total, zero failures). These are isolated unit tests using injected dependencies and did not modify Supabase data.
- The deletion pipeline has Deno unit tests for lock ordering, every failure stage, path ownership validation, recursive/paginated Storage inventory, 100-object batching, and retries after partial Storage cleanup, profile deletion failure, and Auth deletion failure. These tests use injected dependencies and do not touch Supabase data.
- Migration `20261202172820_serialize_account_deletion_workers` adds the deletion attempt token and lease expiry. Edge Function `delete-account` is deployed as version 14 with lease claim/renewal, immediate lease release after recoverable failures (clearing the expiry to `NULL` for immediate retry), and a 409 response for an already-running deletion. The lease is ten minutes, longer than Supabase's documented maximum Edge Function wall-clock duration (150 seconds on Free, 400 seconds on paid plans); if an invocation crashes, recovery is possible after expiry.
- Real end-to-end account deletion was successfully exercised through the Incluna settings UI using the disposable account `teste7@gmail.com` and its authenticated browser session. The UI reported success and signed the user out. A subsequent privileged, read-only database verification found zero matching Auth users, profiles, profile-photo metadata rows, deletion-state rows, and Storage objects under that user's UUID. This confirms the complete Auth/profile/photo cleanup path for this test account.
- Authenticated HTTP/JWT integration test `frontend/scripts/security-interactions.integration.mjs` was executed successfully with disposable profile 109 against discoverable profile 96. A legitimate like and block were accepted; duplicate like (23505), self-like, spoofed `from_id`, spoofed `blocker_id`, like after block, spoofed `reporter_id`, and oversized report details were rejected. A legitimate report was accepted and readable by its author. The test used the real publishable client key and password sign-in; no service-role credential or manually supplied JWT was used. The exact temporary report, likes, blocks, and three rate-limit events generated by this test were subsequently removed and independently verified absent. Cross-user report-read isolation and an HTTP attempt against a separate private target profile remain to be tested.

## Known follow-ups and limitations

- Supabase Auth leaked-password protection remains unavailable on the current plan. The signup server action enforces 12 characters, but this check can be bypassed by calling the public Auth API directly; set the Auth service's own minimum length to 12 in project Auth settings when available. Minimum length is not breach-password screening.
- One orphaned folder in the private `photos` bucket contains six objects but has no matching Auth user, profile, or deletion-state row. It is not publicly readable. Remove it through the Supabase Storage API; do not delete rows directly from `storage.objects`.
- Supabase's security advisor reports the two new private rate-limit tables as RLS-enabled with no policies. This is intentional: application roles have no table privileges, and only privileged trigger code accesses them. The advisor also continues to report the pre-existing leaked-password protection limitation. The current discovery UI does not yet implement like/block actions.
- Rate-limit defaults are conservative initial technical safeguards, not final product policy. They can be tuned in `private.abuse_rate_limit_config` after observing real usage. The private event table will need periodic privileged pruning; events older than the maximum configured window are no longer needed for enforcement.
- Report retention, profile-deletion FK behavior, and the manual retention cleanup procedure still need controlled tests with disposable accounts/reports.
- Optional profile-field consent types (`gender`, `interested_in`, `religion`) still need their own legal text/version allowlists before enabling those consent flows.
- Security review is ongoing; these checks reduce known exposure but do not guarantee the application is vulnerability-free.
