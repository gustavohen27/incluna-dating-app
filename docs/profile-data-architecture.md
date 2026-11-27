# Profile data architecture (foundation)

## Current state

The application currently stores profile answers as a flat JSON object in
`people.data`, keyed by the English labels in `tipos.py`. The UI and search
logic read those labels directly.

## Foundation added

`profile_schema.py` introduces:

- Stable, namespaced IDs for every existing profile field.
- A field registry containing the stable ID, current display label, category,
  and required/optional status.
- Two field-visibility levels: `public` and `private`.
- A reserved `custom.<immutable-id>` namespace for future user-created
  questions.

The IDs are explicit constants. Do not regenerate them from labels or change
an existing ID just because its display label is renamed or translated.

## Visibility and matching

Profile-field visibility is independent from likes and matches:

- `public`: the field may be shown to other users who are allowed to view the
  profile.
- `private`: the field is visible only to the profile owner.
- A mutual match does not automatically reveal additional profile fields.
  The match's purpose is to enable chat when that feature is implemented.

## Important: no data migration yet

This commit does not change `people.data`, the Streamlit UI, database
queries, profile visibility, or compatibility calculations. Existing profiles
remain in their current format. The registry is a foundation for a later,
reviewed migration.

## Next implementation stages

1. Design and test a backwards-compatible profile serialization format.
2. Add per-field visibility preferences with conservative defaults.
3. Implement server-side authorization so hidden values are not returned by
   discovery/search endpoints. Hiding a value only in Streamlit is not
   sufficient.
4. Replace direct reads of other users' `people.data` with a restricted
   server-side discovery interface.
5. Enforce photo visibility separately from profile-field visibility.
6. Migrate existing records only after backup, migration tests, and a rollback
   plan are ready.

User-created questions are intentionally deferred. When implemented, each
question must have an immutable application-generated ID and its own
validation, visibility, deletion, and moderation rules.
