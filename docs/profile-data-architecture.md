# Profile data architecture

## Current storage

Profile answers are currently stored in the `people.data` JSONB column as a
flat object keyed by the English labels in `tipos.py`. The application still
has legacy code that reads other users' complete profile JSON. That behavior
must be removed before the broad SELECT policy is replaced.

## Stable field identifiers

`profile_schema.py` maps each existing field label to a stable ID. IDs must
not be regenerated from labels or changed when a display label is renamed or
translated. The display name uses `basics.display_name`; age uses
`basics.age`.

## Visibility rules

- Each profile field has an independent `public` or `private` setting.
- Every field defaults to `private`, including fields on existing profiles
  when no saved setting exists.
- Missing visibility entries are interpreted as private.
- Unknown data keys (including consent metadata and photo paths) are never
  exposed by the public-profile projection.
- Name and age may be required during registration while remaining optional
  to display to other users.
- A match does not unlock profile fields.
- Photo access is a separate permission and must not be inferred from the
  visibility setting of a profile field.

## Display rules

The main discovery card may display only the profile photo, the display name
(if public and enabled for display), age (if public and enabled for display),
and compatibility indicators computed from fields that the viewer is
authorized to use.

Other profile thumbnails may display only the display name and age, subject
to the same visibility checks. A display preference can hide a public field,
but it can never make a private field visible.

## Security requirements before rollout

1. Add a dedicated `visibility` JSONB column with an empty-object default.
2. Treat absent field settings as private in every server-side query.
3. Provide a restricted authenticated RPC for discovery that returns only
   explicitly public, allowlisted profile fields.
4. Keep direct profile SELECT restricted to the owner's own row.
5. Ensure filters and compatibility calculations receive only fields the
   viewer is authorized to use, so private values cannot be inferred.
6. Protect photos separately through Storage policies and an explicit photo
   publication decision.
7. Test with two separate authenticated accounts before enabling discovery.

Do not drop the existing broad SELECT policy until the restricted discovery
RPC is installed, the application has been switched to it, and the security
tests have passed. Do not expose the service-role key to the application.

## Migration status

The stable-ID registry and private-by-default helper are groundwork only.
They do not yet alter database rows, RLS policies, RPCs, Storage policies, or
the Streamlit UI. Existing profile data remains unchanged.
