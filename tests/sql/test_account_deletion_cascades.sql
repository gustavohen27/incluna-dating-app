-- Catalog-level regression test for account-deletion foreign-key behavior.
-- Read-only assertions; no account or application data is modified.
DO $$
DECLARE
  constraint_definition text;
  constraint_name text;
BEGIN
  FOREACH constraint_name IN ARRAY ARRAY[
    'people_user_id_fkey',
    'account_deletion_state_user_id_fkey',
    'consent_events_user_id_fkey',
    'abuse_rate_limit_events_actor_user_id_fkey',
    'profile_photos_profile_id_fkey',
    'likes_from_id_fkey',
    'likes_to_id_fkey',
    'blocks_blocker_id_fkey',
    'blocks_blocked_id_fkey'
  ]
  LOOP
    SELECT pg_get_constraintdef(oid)
      INTO constraint_definition
      FROM pg_constraint
     WHERE conname = constraint_name
       AND contype = 'f';

    IF constraint_definition IS NULL
       OR constraint_definition NOT LIKE '%ON DELETE CASCADE%' THEN
      RAISE EXCEPTION 'Expected ON DELETE CASCADE for %; found %',
        constraint_name, constraint_definition;
    END IF;
  END LOOP;

  FOREACH constraint_name IN ARRAY ARRAY[
    'reports_reporter_id_fkey',
    'reports_reported_id_fkey',
    'report_retention_holds_created_by_fkey',
    'report_retention_holds_released_by_fkey'
  ]
  LOOP
    SELECT pg_get_constraintdef(oid)
      INTO constraint_definition
      FROM pg_constraint
     WHERE conname = constraint_name
       AND contype = 'f';

    IF constraint_definition IS NULL
       OR constraint_definition NOT LIKE '%ON DELETE SET NULL%' THEN
      RAISE EXCEPTION 'Expected ON DELETE SET NULL for %; found %',
        constraint_name, constraint_definition;
    END IF;
  END LOOP;

  SELECT pg_get_constraintdef(oid)
    INTO constraint_definition
    FROM pg_constraint
   WHERE conname = 'report_retention_holds_report_id_fkey'
     AND contype = 'f';

  IF constraint_definition IS NULL
     OR constraint_definition NOT LIKE '%ON DELETE CASCADE%' THEN
    RAISE EXCEPTION 'Report-retention hold must cascade when its report is deleted';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM private.abuse_rate_limit_events AS event
      LEFT JOIN auth.users AS account ON account.id = event.actor_user_id
     WHERE account.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Orphaned abuse-rate-limit actor rows exist';
  END IF;
END;
$$;
