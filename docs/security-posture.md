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
- Account deletion first commits a `deleting` state under the same account-state row lock used to serialize photo uploads. It inventories all objects in the user's Storage folder, validates every path belongs to that user, removes objects in batches, removes the profile, and finally deletes the Auth user.
- `people` and `account_deletion_state` reference `auth.users` with `ON DELETE CASCADE`; profile photos, likes, and blocks cascade from profile deletion. Reports preserve their records but set deleted profile references to NULL.
- Security response headers are configured for the Next.js frontend.
- `likes` and `blocks` have RLS enabled. Inserts are restricted to the authenticated profile owner; reads are limited to interactions involving the current user's profile; deletes are limited to interactions initiated by the current user.
- Database constraints reject self-likes and self-blocks (`likes_no_self_like`, `blocks_no_self_block`).
- Direct `likes` INSERTs now additionally pass through `private.can_like_profile_impl`, which requires the target profile to be discoverable, owned by a different active account, and not blocked in either direction. The guard checks the caller's active session and account state; its EXECUTE privilege is limited to `authenticated`.
- The public consent RPC is a `SECURITY INVOKER` wrapper with a fixed search path. It delegates to a private-schema `SECURITY DEFINER` implementation; execution of that implementation is granted only to `authenticated`, and revoked from `PUBLIC` and `anon`.
- `public.reports` has authenticated column-level INSERT grants only for `reporter_id`, `reported_id`, `reported_name`, `reason`, and `details`; its RLS policy requires `reporter_id` to belong to the current user and an active account. Authenticated SELECT is similarly limited to the reporter's own reports.
- `public.report_retention_holds` has no application-role policies or grants; it remains an administrative-only table. Report/profile foreign keys use `ON DELETE SET NULL`, and hold rows cascade when their report is deleted.
- Auth user creation now requires all signup consent flags and the exact terms/privacy version `2026-12-draft-2` at the database trigger boundary; the consent ledger independently enforces the same version. This matches `legal.py`, the legal document display, and the frontend signup constant.
- Photo consent grants are accepted only for version `2026-11-photo-1`; revocation remains possible without supplying a version.

## Verification performed

- Anonymous direct SELECT on `public.people` is denied by database privileges.
- Anonymous access to `storage.objects` returned no rows while privileged inventory confirmed private objects exist.
- An authenticated role with a fabricated/nonexistent session received no discovery results.
- Authenticated direct `INSERT`, `UPDATE`, and `DELETE` privileges on `public.people` are absent.
- The validated profile-creation RPC was exercised with a disposable test account. It created a profile with empty visibility and discovery disabled; the temporary profile was then removed.
- `tests/sql/test_profile_write_privileges.sql` checks the direct-write privilege boundary.
- `tests/sql/test_like_block_self_interaction_constraints.sql` verifies self-like and self-block attempts fail with check violations; the test transaction rolls back.
- `tests/sql/test_private_consent_rpc_privileges.sql` asserts the public wrapper is SECURITY INVOKER, the private implementation remains SECURITY DEFINER, authenticated can execute both, and anon can execute neither.
- `tests/sql/test_consent_version_allowlist.sql` verifies the live signup/photo version guards and rejects existing granted ledger entries with unsupported versions.
- Migrations `20261202165957_enforce_current_consent_versions` and `20261202170207_require_current_signup_consent` were applied and verified. The live database confirms signup requires complete consent using `2026-12-draft-2`, photo grants use `2026-11-photo-1`, and there are no existing granted signup/photo ledger entries with unsupported versions.
- The live database confirmed both self-interaction constraints are validated. Existing data had zero self-likes and zero self-blocks before applying them.
- Migration `20261202171105_enforce_like_target_discoverability_and_blocks` was applied. The SQL guard test passed; live privilege inspection confirmed fixed `search_path`, `SECURITY DEFINER`, EXECUTE granted to `authenticated`, and denied to `anon` and `PUBLIC`. Calling the guard without an authenticated session returned `false`.
- Live function privilege inspection confirmed the public consent wrapper is SECURITY INVOKER, the private implementation is SECURITY DEFINER, authenticated can execute both, and anon can execute neither. The Supabase security advisor no longer reports an exposed SECURITY DEFINER consent wrapper.
- The discovery implementation excludes both directions of block relationships from results.
- The live database currently has zero accounts stuck in `deleting` state. Current counts at review: 3 Auth users, 2 profiles, 6 photo metadata rows, and 4 consent events.
- Report-retention review found 1 report, 0 active investigation holds, and 0 reports past the 180-day normal retention window without a hold. The report contents were not inspected. There are currently no active Auth sessions joined to profiles, so a realistic authenticated report-submission test was not run during this review.
- No real account deletion was executed as part of this review; destructive end-to-end testing remains to be done with a disposable account and explicit observation of Storage/Auth cleanup.
- Frontend CI includes full dependency audit, npm signature verification, ESLint, compatibility tests, image tests, and a production build.

## Known follow-ups and limitations

- Supabase Auth's leaked-password protection remains disabled and is reported by the Supabase security advisor. The project owner previously confirmed this control is unavailable on the current plan. The signup server action enforces 12 characters, but this check can be bypassed by calling the public Auth API directly. Set the Auth service's own minimum password length to 12 in the project Auth settings; this is a separate setting from leaked-password protection. The Supabase tools available in this session cannot change that Auth setting, so it remains a dashboard follow-up. A minimum length is not equivalent to checking passwords against known breaches.
- One orphaned folder in the private `photos` bucket contains six objects but has no matching Auth user, profile, or deletion-state row. It is not publicly readable and anonymous Storage queries cannot see it. Remove it through the Supabase Storage API when an authorized cleanup path is available; do not delete rows directly from `storage.objects`.
- Supabase reports four RLS-enabled tables without policies: `private.consent_events`, `private.invite_config`, `public.account_deletion_state`, and `public.report_retention_holds`. These are intentionally restricted to privileged server/database code and have no direct client table grants.
- The current discovery UI does not yet implement like/block actions. Like target eligibility is enforced at the database INSERT policy, including discoverability, active target account, and blocks in either direction. The private guard's live privileges and fixed `search_path` were inspected; the SQL policy/privilege test passed. A full authenticated positive/negative integration test with disposable accounts is still pending. Block INSERT currently requires an active caller who owns `blocker_id`, uses foreign keys to require an existing target profile, and has a validated no-self-block constraint; reads/deletes are limited to blocks initiated by the caller. No interaction rate limits currently exist. Before connecting these actions to the UI, add abuse controls/rate limits with explicit product limits and test concurrency.
- Live interaction table counts at this review: 0 likes, 0 blocks, and 1 report. The reports table has owner-scoped INSERT/SELECT policies; `reporter_id` and `reported_id` become NULL when associated profiles are deleted, preserving the report record. Report reasons/details currently have no database length/allowlist constraints and no rate limiting. Report storage and retention controls are present, but end-to-end report submission, profile-deletion FK behavior, and the manual retention cleanup procedure still need controlled tests with a disposable account/report.
- The signup and photo consent versions are now allowlisted at the database boundary. Optional profile-field consent types (`gender`, `interested_in`, `religion`) still require a non-empty version when granted, but do not yet have their own database allowlist; define and align their legal text/version identifiers before enabling those consent flows in the frontend.
- Security review is ongoing; these checks reduce known exposure but do not constitute a guarantee that the application is vulnerability-free.
