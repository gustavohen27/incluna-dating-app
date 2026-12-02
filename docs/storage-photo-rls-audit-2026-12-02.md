# Incluna Storage and photo RLS audit — 2026-12-02

Project: `jgxkfuwucshbvfbexrtl`  
Branch: `security/profile-photo-integration`

## Scope and method

Read-only inspection of the `photos` bucket configuration, RLS policies and grants on `storage.objects`, RLS and grants on `public.profile_photos`, `public.people`, and `public.account_deletion_state`, relevant constraints and triggers, photo authorization functions, and the deployed account-deletion Edge Function. No object bytes, photo filenames, profile values, user identifiers, credentials, tokens, or report contents were inspected. No Storage rows were modified or deleted.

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

- A live two-account authenticated Storage integration test was subsequently executed successfully on 2026-12-02 using two disposable accounts. It verified owner upload/read, cross-account denial for a private photo, rejection of a foreign-folder upload, authorized read while published, and denial again after the owner made the photo private. The script also checked that the authorization RPC returned false after revocation and used unique cache-busting values for each download to avoid reusing a previously cached response. The test's cleanup completed without reporting an error. This validates the tested Storage/RLS path; it does not establish that every possible cache layer or delivery path has been exhaustively tested.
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

## Authenticated Storage integration test prepared

Added `frontend/scripts/security-storage-isolation.integration.mjs` and the `npm run test:storage-security` command. The test uses two disposable accounts and the publishable key from the local frontend environment; passwords are entered through a hidden terminal prompt and are never printed. It creates one tiny synthetic JPEG, verifies owner upload/read, cross-account denial for private images and metadata, rejection of uploads into another account's folder, authorized publication/read by the second account, and denial again after the owner makes the image private. Its cleanup removes only the exact random object paths and metadata IDs created by that run, through the Storage API and authenticated metadata API.

The script was executed successfully on 2026-12-02 using two distinct disposable accounts. All assertions passed: private-photo download denied to the other account; foreign-folder upload denied; published-photo download allowed; and download denied again after the owner made the photo private. The test verified the post-revocation authorization RPC returned false and used a unique cache-busting value for each download. Cleanup completed without reporting an error. The test uses the publishable key and hidden terminal password prompts; no passwords or tokens are printed. Preconditions for future runs remain: owner photo consent active, discovery enabled, at least one free gallery slot, and no mutual block.


## Authenticated HTTP route integration test prepared

- Added `frontend/scripts/security-photo-routes.integration.mjs`, exposed as `npm run test:photo-routes`. Unlike the Storage SDK test above, this script signs in through the SSR cookie format and sends real HTTP requests to the running Next.js app.
- The test exercises the upload handler, owner-only profile-photo delivery, cross-account ID denial, unauthenticated denial, discovery denial while private, discovery access while published, denial after blocks in either direction, access restoration after unblocking, denial after privatization, path-traversal rejection, and response cache/security headers.
- It uses two disposable accounts, requires active photo consent, discovery enabled, one free gallery slot, and no pre-existing block between the accounts. It uploads a synthetic 24×24 JPEG through the app and removes the exact test object and metadata through the Storage and authenticated database APIs in its cleanup block.
- **Prepared but not yet executed.** Run the app locally and execute `npm run test:photo-routes` in a second terminal. A successful run is required before recording these HTTP behaviors as verified. The test does not use service-role credentials or print passwords.
