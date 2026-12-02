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
- Account deletion uses an authenticated Edge Function with JWT verification and a pinned Supabase SDK dependency.
- Security response headers are configured for the Next.js frontend.
- `likes` and `blocks` have RLS enabled. Inserts are restricted to the authenticated profile owner; reads are limited to interactions involving the current user's profile; deletes are limited to interactions initiated by the current user.
- Database constraints now reject self-likes and self-blocks (`likes_no_self_like`, `blocks_no_self_block`).

## Verification performed

- Anonymous direct SELECT on `public.people` is denied by database privileges.
- Anonymous access to `storage.objects` returned no rows while privileged inventory confirmed private objects exist.
- An authenticated role with a fabricated/nonexistent session received no discovery results.
- Authenticated direct `INSERT`, `UPDATE`, and `DELETE` privileges on `public.people` are absent.
- The validated profile-creation RPC was exercised with a disposable test account. It created a profile with empty visibility and discovery disabled; the temporary profile was then removed.
- `tests/sql/test_profile_write_privileges.sql` checks the direct-write privilege boundary.
- `tests/sql/test_like_block_self_interaction_constraints.sql` verifies self-like and self-block attempts fail with check violations; the test transaction rolls back.
- The live database confirmed both new constraints are validated. Existing data had zero self-likes and zero self-blocks before applying them.
- The discovery implementation excludes both directions of block relationships from results.
- Frontend CI includes full dependency audit, npm signature verification, ESLint, compatibility tests, image tests, and a production build.

## Known follow-ups and limitations

- Supabase Auth's leaked-password protection remains disabled and is reported by the Supabase security advisor. The project owner previously confirmed this control is unavailable on the current plan. The signup server action enforces 12 characters, but this check can be bypassed by calling the public Auth API directly. Set the Auth service's own minimum password length to 12 in the project Auth settings; this is a separate setting from leaked-password protection. The Supabase tools available in this session cannot change that Auth setting, so it remains a dashboard follow-up. A minimum length is not equivalent to checking passwords against known breaches.
- One orphaned folder in the private `photos` bucket contains six objects but has no matching Auth user, profile, or deletion-state row. It is not publicly readable and anonymous Storage queries cannot see it. Remove it through the Supabase Storage API when an authorized cleanup path is available; do not delete rows directly from `storage.objects`.
- Supabase reports four RLS-enabled tables without policies: `private.consent_events`, `private.invite_config`, `public.account_deletion_state`, and `public.report_retention_holds`. These are intentionally restricted to privileged server/database code and have no direct client table grants.
- The current discovery UI does not yet implement like/block actions. Before those features are connected, add server-side validation that prevents likes to profiles that are undiscoverable, inactive, or blocked in either direction; consider abuse/rate limits as part of the interaction API. Current RLS ownership checks alone do not enforce those business rules.
- Security review is ongoing; these checks reduce known exposure but do not constitute a guarantee that the application is vulnerability-free.
