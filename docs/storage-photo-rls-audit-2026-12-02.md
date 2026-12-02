# Incluna Storage and photo RLS audit — 2026-12-02

Project: `jgxkfuwucshbvfbexrtl`  
Branch: `security/profile-photo-integration`

## Scope and method

Read-only inspection of the `photos` bucket configuration, RLS policies and grants on `storage.objects`, RLS and grants on `public.profile_photos`, `public.people`, and `public.account_deletion_state`, relevant constraints and triggers, photo authorization functions, and the deployed account-deletion Edge Function. No object bytes, photo filenames, profile values, user identifiers, credentials, tokens, or report contents were inspected. No Storage rows were modified or deleted during the static catalog inspection.

## Confirmed controls

- The `photos` bucket is private, with a 2 MiB upload limit and an allowlist of JPEG, PNG, and WebP MIME types.
- RLS is enabled on `storage.objects`, `public.profile_photos`, `public.people`, and `public.account_deletion_state`.
- Storage policies grant application access only to `authenticated`. There are no `anon` policies. Although the database role ACL reports table-level privileges for `anon` on `storage.objects`, RLS remains enabled and no anonymous policy grants row access.
- Uploads are constrained to the caller's UUID folder, require an active writable account and current photo consent, and are limited to six active objects per account by a BEFORE INSERT trigger that serializes uploads against account deletion and concurrent uploads.
- The photo metadata INSERT policy requires `is_public = false`, ties `profile_id` to a profile owned by `auth.uid()`, checks that the path starts with the same UUID, requires an active writable account, and requires active photo consent.
- Photo metadata UPDATE checks ownership of both the target profile and path prefix, checks active account status, and requires active consent when setting `is_public = true`. SELECT and DELETE are limited to the caller's own profile.
- The profile-photo limit trigger independently validates that the path belongs to the profile owner, that the account is active, and that the six-photo metadata limit is not exceeded.
- The public photo-authorization wrapper is SECURITY INVOKER. Its private SECURITY DEFINER implementation uses a fixed search path and checks the viewer's live session and active deletion state, the owner's active deletion state, the exact published metadata path, matching owner-folder prefix, profile discoverability, current photo consent, and blocks in either direction.
- The public photo authorization RPC is executable by authenticated users but not anon. Its private implementation is not executable by anon. Trigger functions are not executable directly by anon or authenticated.
- The deployed `delete-account` Edge Function remains version 14 with JWT verification enabled. Its code validates the token and live Auth session before using the service role internally; it inventories only the account's own Storage folder, validates every candidate path against the account UUID, removes files through the Storage API, and uses the deletion lease/fencing mechanism.
- A read-only aggregate check found zero objects in the `photos` bucket at audit time. No object names or contents were returned.

## Application upload and image-delivery review

The Next.js routes were reviewed on the active branch:

- `POST /api/profile-photos` requires same-origin requests, validates the authenticated user and live session, enforces bounded request size and original image size, checks photo consent, derives the profile from the authenticated user, normalizes the image, generates the Storage path server-side under the caller's UUID, uploads with `upsert: false`, and creates private metadata. Failed metadata registration attempts compensate by deleting the metadata row and Storage object through their APIs.
- `GET /api/profile-photos/[photoId]` validates the numeric ID, authenticates the user and live session, scopes the metadata lookup to the caller's own profile, verifies the path prefix, and downloads through Storage RLS. Responses use private no-store caching, CORP same-origin, and nosniff.
- `GET /api/discovery-photos` accepts only a narrow two-segment UUID/file path shape, authenticates the viewer and live session, re-checks the photo authorization RPC on every request, then downloads through Storage RLS. Responses use private no-store caching, CORP same-origin, and nosniff.
- The app does not rely on public-bucket URLs or signed URLs for these image responses.

## Limitations and follow-ups

- The live two-account Storage SDK integration test passed on 2026-12-02 using two disposable accounts. It verified owner upload/read, cross-account denial for a private photo, rejection of a foreign-folder upload, authorized read while published, and denial again after the owner made the photo private. It also checked that the authorization RPC returned false after revocation and used unique cache-busting values for downloads. Cleanup completed without reporting an error.
- The live two-account HTTP integration test for the Next.js routes also passed on 2026-12-02. See the detailed test record below. This validates the exercised routes and scenarios; it does not establish that every possible cache layer, delivery path, or attack path has been exhaustively tested.
- The Supabase Dashboard's exposed-schema configuration is not visible through the SQL catalog queries. Preserve the earlier requirement to confirm that `private` is not in the Data API exposed-schema list before launch. Authenticated has USAGE on `private` and EXECUTE on some internal helpers needed by invoker wrappers; exposing that schema would change the attack surface.
- No additional confirmed Storage/RLS authorization bypass was identified in this pass. This is not a guarantee that every possible attack path has been exhausted.
- Storage metadata must remain managed through the Storage API. Never delete rows directly from `storage.objects`, because doing so can orphan the underlying object.

## Additional catalog checks

- No ordinary or materialized views were found in the `public` or `graphql_public` schemas, so this pass found no view whose default view-owner RLS behavior could expose underlying rows.
- The `storage.objects` table ACL reports table-level privileges for `anon`, but there is no `anon` RLS policy. All project-specific Storage policies target `authenticated`; anonymous row access remains denied by RLS. This is defense-in-depth dependent: do not add anonymous policies or disable RLS. Consider reducing the broad table ACL only after confirming it does not interfere with Storage's service operation model.
- The active Storage policies include owner-folder SELECT/DELETE, owner-folder INSERT with active-account and photo-consent checks, and an additional SELECT policy for currently authorized published photos. There is no client UPDATE policy for Storage objects, and the app uploads with `upsert: false`.
- The platform's `storage.protect_delete()` statement trigger rejects direct SQL DELETE on Storage tables unless the Storage API has set its internal allow flag. This confirms why object cleanup must continue through Storage API/Dashboard rather than SQL.
- The app's photo deletion action first removes the exact owner-scoped object through the Storage API and then deletes the matching metadata row under the same profile. If metadata deletion fails, retrying the action is designed to be safe because removing an already-absent object is idempotent.

## Project-wide advisor snapshot (2026-12-02)

A fresh Supabase issue check completed all security, performance, and health categories:

- One security warning remains: leaked-password protection is disabled on the current Auth configuration. The owner previously confirmed this is unavailable on the current Free plan. Password length and character-class checks are enforced in the application and configured Auth password policy, but this does not replace breached-password screening.
- Six RLS-without-policy INFO findings remain on intentionally restricted administrative/private tables. Application roles do not have direct table privileges for those stores; the findings are not evidence of anonymous or authenticated row access.
- Four unused-index INFO findings were reported on likes, reports, and report-retention metadata. The app has not launched and has very little production-like query traffic, so these indexes should not be removed based on a cold usage counter. Revisit after representative workload measurements.
- No critical or warning-level database performance/health finding was returned in this check.

The current Supabase docs also recommend reviewing Auth CAPTCHA/bot protection and production rate limits before public launch. Their current Dashboard values were not available through the connected project tools in this pass; no settings were changed.

## Authenticated Storage integration test — passed

Added `frontend/scripts/security-storage-isolation.integration.mjs` and the `npm run test:storage-security` command. The test uses two disposable accounts and the publishable key from the local frontend environment; passwords are entered through a hidden terminal prompt and are never printed. It creates one tiny synthetic JPEG, verifies owner upload/read, cross-account denial for private images and metadata, rejection of uploads into another account's folder, authorized publication/read by the second account, and denial again after the owner makes the image private. Its cleanup removes only the exact random object paths and metadata IDs created by that run, through the Storage API and authenticated metadata API.

The script was executed successfully on 2026-12-02 using two distinct disposable accounts. All assertions passed: private-photo download denied to the other account; foreign-folder upload denied; published-photo download allowed; and download denied again after the owner made the photo private. The test verified the post-revocation authorization RPC returned false and used a unique cache-busting value for each download. Cleanup completed without reporting an error. The test uses the publishable key and hidden terminal password prompts; no passwords or tokens are printed. Preconditions for future runs remain: owner photo consent active, discovery enabled, at least one free gallery slot, and no mutual block.

## Authenticated HTTP route integration test — passed

Added `frontend/scripts/security-photo-routes.integration.mjs` and exposed it as `npm run test:photo-routes`. Unlike the Storage SDK test, this script signs in through the SSR cookie format and sends real HTTP requests to the running Next.js app.

Executed successfully on 2026-12-02 with two distinct disposable accounts. All assertions passed:

- Upload through `POST /api/profile-photos` returned HTTP 201.
- The owner retrieved the private photo through `GET /api/profile-photos/[photoId]` (HTTP 200); expected security/cache headers and JPEG content were verified.
- A different authenticated account could not retrieve the private photo by ID (HTTP 404).
- Unauthenticated access to the profile-photo route was denied (HTTP 404).
- The discovery route denied the private photo (HTTP 404).
- A path-traversal attempt was rejected (HTTP 404).
- The viewer could retrieve the published photo through the discovery route (HTTP 200), with expected headers and JPEG content.
- A block created by the viewer denied delivery (HTTP 404); removing it restored delivery (HTTP 200).
- A block created by the owner also denied delivery (HTTP 404); removing it restored delivery (HTTP 200).
- Making the photo private revoked discovery delivery (HTTP 404).

The terminal output reported the test result as passed. The cleanup section reported no cleanup error. The test used a synthetic 24×24 JPEG, hidden password prompts, the publishable key, and the local running Next.js server; it did not use service-role credentials or print passwords/tokens. Preconditions for future runs remain: active photo consent, discovery enabled, a free gallery slot, and no pre-existing block between the accounts.

## HTTP test environment checks

The user's local `npm run lint` completed with zero errors and three existing `@next/next/no-img-element` warnings in discovery and the profile photo lightbox. The local `npm run build` completed successfully, including type validation and generation of all 17 static pages. The warnings were left unchanged to avoid introducing image-optimization behavior or possible provider costs without a demonstrated need.

## Profile-photo upload abuse controls

Implemented on 2026-12-02:

- Added a private per-account rolling-window counter with a maximum of 10 authenticated upload attempts per hour. The counter includes malformed requests and invalid images, and is consumed after authentication plus active-session validation but before reading the request body or decoding the image.
- The database upsert is atomic per Auth user, so concurrent requests and multiple application instances share the same limit. The counter is capped at 11 to avoid unbounded growth and is deleted automatically when its Auth account is deleted.
- The private counter table has RLS enabled and no client table privileges. The public RPC wrapper is SECURITY INVOKER; its narrowly scoped implementation lives in the unexposed private schema and checks auth.uid().
- The route returns HTTP 429 with Retry-After: 3600 after the limit. If the rate-limit check itself fails, the route fails closed with HTTP 503.
- Image normalization now decodes/resizes the original once. If the first normalized JPEG exceeds 2 MiB, subsequent quality reductions re-encode the bounded JPEG instead of repeatedly decoding the untrusted original.
- Added npm run test:photo-upload-rate-limit, an HTTP integration test that sends 12 concurrent authenticated malformed requests and expects 10 HTTP 400 responses followed by 2 HTTP 429 responses.

Database verification completed:

- The counter table exists, RLS is enabled, and neither anon nor authenticated can read it directly.
- anon cannot execute the public RPC; authenticated can execute the public invoker wrapper.
- Account deletion cascades to the counter row.
- A rollback-only SQL test returned exactly 10 allowed attempts and 1 blocked attempt out of 11; the test transaction was rolled back, leaving no test counter state.
- The Security Advisor no longer reports an exposed SECURITY DEFINER rate-limit RPC. Existing INFO findings for private tables with RLS and no policies remain intentional; leaked-password protection remains disabled due to the project's current plan limitation.

Pending local verification: run the new HTTP integration test with a new disposable account. The test consumes that account's hourly allowance, so do not use an account needed for normal testing. Also rerun image tests, lint, and build after pulling the branch.
Local verification completed after the upload-rate-limit changes:

- `npm run test:image`: passed, 5/5 tests.
- `npm run lint`: passed with zero errors; the same three existing `@next/next/no-img-element` warnings remain.
- `npm run build`: passed; all 17 static pages were generated and type validation succeeded.
- `npm run test:photo-upload-rate-limit`: passed against the local Next.js server. Twelve concurrent authenticated malformed requests produced exactly 10 HTTP 400 responses and 2 HTTP 429 responses, confirming that the attempt counter is applied before request-body parsing and handles concurrency.

The disposable test account used for this HTTP test is rate-limited until its one-hour window expires. No photo was uploaded by this test.

## Interaction rate-limit event retention

Implemented and deployed migration `20261202223000_prune_expired_interaction_rate_limit_events`:

- The existing interaction rate-limit function now prunes expired rows for the same authenticated account and action before counting active events.
- Cleanup runs only after acquiring the same per-account/per-action transaction advisory lock used by the counter and insert. This preserves the existing concurrency guarantee.
- The deletion is scoped to one actor/action and only rows at or before that action's configured sliding-window cutoff. Active events for all other accounts/actions are untouched.
- Existing limits remain unchanged: likes 60/hour, blocks 10/day, reports 5/day.
- No scheduled job or paid service is required; cleanup occurs lazily when a user performs the corresponding interaction.
- Verification confirmed the private implementation remains SECURITY DEFINER with a fixed search path, is not executable by anon/authenticated directly, and remains executable by service_role for trigger-mediated execution.
- A rollback-only SQL test inserted an expired event, invoked the function, verified the expired event was pruned and a fresh event inserted, then rolled back all test writes.
- Security Advisor continues to show the existing intentional RLS-without-policy INFO findings and the known leaked-password-protection warning. Performance Advisor continues to show four unused-index INFO findings; no indexes were removed.


## Concurrent gallery-position protection

Implemented migration `20261202222404_enforce_unique_profile_photo_positions`:

- Added a database-enforced unique constraint on `(profile_id, position)`, so two concurrent requests cannot register different photos in the same gallery slot.
- The constraint is `DEFERRABLE INITIALLY IMMEDIATE`. This preserves the existing primary-photo swap operation, which updates two positions in one SQL statement, while checking uniqueness at statement completion.
- The upload route recognizes a violation of this specific constraint after its compensating metadata/Storage cleanup and returns HTTP 409 with a refresh-and-retry message. Other unique violations are not reclassified as position conflicts.
- The existing six-photo trigger remains in place and independently serializes/counts inserts. The new constraint complements it; it does not replace the six-photo cap.
- Before applying the migration, a read-only check found no duplicate positions. After application, catalog verification confirmed the constraint is deferrable and initially immediate.
- Extended `npm run test:photo-routes` to issue two simultaneous uploads into the same free position and require exactly one HTTP 201 and one HTTP 409, with exactly one resulting metadata row. This test still needs to be run locally against the user's running Next.js app with two disposable accounts.


## Direct-upload bypass closure — deployed 2026-12-02

Migration `20261202223719_close_direct_profile_photo_upload_bypass` was applied and verified:

- Removed the authenticated INSERT policies from `storage.objects` and `public.profile_photos`. Authenticated users can no longer upload directly through the Storage SDK or insert photo metadata directly through the Data API.
- Revoked the `authenticated` role's table-level INSERT privilege on `public.profile_photos`. The server-side `service_role` has only the additional INSERT/DELETE grants needed by the validated upload route, including sequence access for metadata IDs.
- Replaced the nonnegative-only position check with a database constraint requiring positions 0 through 5.
- Hardened both BEFORE INSERT trigger functions. They preserve the active-account lock and six-item limits, lock the profile row to serialize with consent changes, and require the latest photo consent event to be granted before accepting either a Storage object or metadata row. Existing trigger bindings remain in place; no direct SQL deletion from Storage is used.
- Existing owner-scoped SELECT/UPDATE/DELETE policies remain. This preserves reading, changing publication/position, and deleting the user's own photos. The public-photo authorization policy also remains.

The upload route now continues to authenticate and validate the user session, rate limit, consent, profile ownership, request size, and image normalization using the user-scoped client. Only after those checks does it use a server-only Supabase admin client for Storage upload, metadata insertion, and compensating cleanup. The secret key is read only from `SUPABASE_SECRET_KEY`; it is not a `NEXT_PUBLIC_` variable and the admin client is guarded by the `server-only` package.

The local Storage SDK integration script was redesigned to assert that a signed-in owner cannot upload directly into their own folder, another signed-in user cannot upload into that folder, and the owner cannot insert photo metadata directly. The HTTP route integration test continues to exercise the supported upload route, concurrent position conflict, privacy, blocks, and consent revocation.

Required deployment configuration: add the new Supabase secret API key to the server environment as `SUPABASE_SECRET_KEY`. Do not paste it into chat or commit it. The key must remain server-side. Supabase documents that secret keys replace the legacy `service_role` key for trusted server components and bypass RLS; never expose them to browser/mobile code.

Pending local verification after pulling this commit: `npm run test:storage-security`, `npm run test:photo-routes`, `npm run lint`, and `npm run build`. The route integration test requires the Next.js server to be running and two disposable accounts with photo consent active, discovery enabled, a free gallery slot, and no mutual block. The Storage bypass test requires two distinct disposable accounts and active photo consent on the owner.


## Protected profile-photo mutation and deletion — deployed 2026-12-02

Migration `20261202225308_harden_profile_photo_mutations` was applied:

- Removed the authenticated Storage object DELETE policy and the authenticated `profile_photos` DELETE policy.
- Revoked authenticated DELETE on `public.profile_photos`.
- Revoked authenticated table-level UPDATE on `profile_photos` and granted only column-level UPDATE for `is_public` and `position`. Direct changes to `id`, `profile_id`, `path`, and `created_at` are not permitted.
- Removed the client-side deletion server action. The gallery now calls `DELETE /api/profile-photos/[photoId]`, which requires a same-origin request, authenticated user, live session, owner-scoped metadata lookup, and a UUID folder prefix matching the caller. It removes the exact object through the Storage API using the server-only admin client, then deletes the matching metadata row. A retry is safe if Storage removal succeeded but metadata deletion did not.
- Extended the HTTP integration test to assert that direct metadata deletion, direct Storage deletion, and direct path mutation are denied; another account and an unauthenticated caller cannot use the deletion route; and the owner can delete through the protected route with both metadata and object removed.

Catalog verification after migration confirmed that the two DELETE policies are absent, authenticated has no table-level DELETE/UPDATE on `profile_photos`, and column-level UPDATE is limited to `is_public` and `position`. The private `photos` bucket remains private. One existing profile-photo row and one Storage object remained present; the migration did not modify user data.

**Storage ACL caveat:** the SQL execution role does not own `storage.objects` and is not a member of its owner role (`supabase_storage_admin`). As a result, the table-level Storage REVOKE statements in this migration did not remove the pre-existing ACL grants from `anon` and `authenticated`. This was detected during post-migration verification and is not being represented as completed. RLS remains enabled, and the migration removed the only Storage INSERT/UPDATE/DELETE application policies; only SELECT policies for owner/private and authorized published photos remain. Therefore the tested user-facing mutation paths should be denied by RLS, while the broad ACL reduction remains a separate platform-owner permission task. Do not disable Storage RLS or add mutation policies to compensate. The service-role server route continues to perform supported upload/deletion through the Storage API.

Pending local verification after pulling the branch: run `npm run test:photo-routes`, `npm run test:storage-security`, `npm run lint`, and `npm run build`. The HTTP route test requires the local Next.js app running and two disposable accounts; it now creates and deletes a synthetic photo, so use accounts with a free slot and active consent.


## Storage DELETE integration assertion correction

After the first run of the extended HTTP test, the direct Storage SDK `remove()` call returned without an error even though the test could not conclude from that response alone whether RLS had removed the object. Supabase Storage SDK responses are not treated as proof of deletion or denial based only on the `error` field.

The assertion in `frontend/scripts/security-photo-routes.integration.mjs` was corrected in commit `b3f0225`:
- It first confirms the temporary test object is downloadable by its owner.
- It attempts the direct client-side Storage `remove()`.
- It downloads the same object again and requires that it still exists. If the object disappeared, the test fails explicitly because the direct mutation was not blocked.
- The supported server-side deletion route is tested afterward and must remove both the object and matching metadata.

This is a test-logic correction, not a database or policy change. No SQL migration was applied. The corrected live integration assertion remains pending local execution.


## Deletion verification hardened after cache-sensitive test result

The next local run returned HTTP 200 from the protected DELETE route, but the test's subsequent Storage `download()` still returned an object. Because download responses may be cache-sensitive, that result alone could not distinguish an undeleted object from a cached response. The test was changed to use Storage folder listing metadata for both checks: the object must remain listed after a direct client delete attempt, and must no longer be listed after the protected route completes.

The DELETE route was also hardened: after Storage API removal, it lists the exact owner folder and checks that the exact filename is absent before deleting the database metadata. If Storage cannot confirm absence, it returns HTTP 503 and preserves the metadata row so the operation can be retried safely. This prevents a successful-looking Storage response from causing an orphaned metadata/object state.

No SQL migration was applied. The updated route and integration test require a fresh local run; the prior run already deleted its temporary metadata, so do not reuse that old photo ID/path or attempt ad hoc cleanup based on cached download behavior.
