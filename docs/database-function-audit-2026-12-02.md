# Incluna database function audit — 2026-12-02

Project: `jgxkfuwucshbvfbexrtl`  
Branch: `security/profile-photo-integration`

## Scope

Read-only review of PostgreSQL function definitions, function ACLs, schema privileges, RLS policies, and custom trigger functions. No user profile values, photo contents, report text, credentials, tokens, or session identifiers were inspected.

## Discovery hardening

- The base discovery implementation now applies `private.profile_is_discoverable_impl(profile.id)` before returning a profile.
- The filtered discovery implementation delegates to the same base implementation, so it inherits the discoverability requirement.
- Direct EXECUTE on `private.profile_is_discoverable_impl(bigint)` is revoked from `authenticated` and `anon`.
- Public discovery/photo wrappers remain `SECURITY INVOKER`; no new public `SECURITY DEFINER` entry point was introduced.
- Regression assertions are in `tests/sql/test_discovery_function_security.sql`. The live catalog assertions passed after the migration.

## Profile writes, consent, and photo controls

The reviewed public RPCs are invoker wrappers around private implementations. The private implementations reviewed include profile creation, profile-field updates, visibility updates, profile save, consent recording, session validation, account write eligibility, photo consent checks, photo authorization, and primary-photo selection.

The inspected implementations:
- derive the acting user from `auth.uid()`, rather than accepting a caller-supplied owner ID;
- require an active session/account for sensitive writes;
- validate profile field identifiers and allowed values;
- keep optional consent-protected fields out of the ordinary field-update allowlist;
- require current photo consent before publishing photos;
- constrain photo updates to the caller's own profile and path prefix;
- serialize profile/photo updates with row locks where needed.

No additional confirmed authorization bypass was identified in this read-only pass. This is not a claim that all possible attack paths have been exhausted.

## Schema boundary to preserve

The `private` schema currently grants USAGE to `authenticated` but not `anon`; application roles have no CREATE privilege in `private`, `public`, `auth`, `storage`, or `extensions`. Private implementation functions have EXECUTE grants for `authenticated` where required by invoker wrappers.

This arrangement depends on `private` remaining absent from the Supabase Data API's exposed-schema list. Keep only intended API schemas (normally `public` and `graphql_public`) exposed. If `private` is ever exposed, re-audit and revoke direct function/table access before doing so. The database catalog query did not independently reveal the Dashboard's exposed-schema setting.

## Trigger review

The custom SECURITY DEFINER trigger functions reviewed use explicit search paths. No application role has CREATE privilege in the schemas included in their search paths, reducing search-path object-shadowing risk. Public SECURITY DEFINER functions remain trigger-only and have EXECUTE revoked from `anon` and `authenticated`.

## Remaining verification

- Authenticated HTTP/JWT integration coverage is still needed for discovery-off exclusion across the unfiltered and filtered RPCs, plus photo discovery.
- The API exposed-schema setting should be visually confirmed in Supabase Dashboard before launch.
- Continue reviewing new functions and policies as they are added. Security review is ongoing and does not guarantee the absence of vulnerabilities.
