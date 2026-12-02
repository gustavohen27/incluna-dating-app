ALTER TABLE private.abuse_rate_limit_events
  ADD CONSTRAINT abuse_rate_limit_events_actor_user_id_fkey
  FOREIGN KEY (actor_user_id)
  REFERENCES auth.users(id)
  ON DELETE CASCADE;

COMMENT ON CONSTRAINT abuse_rate_limit_events_actor_user_id_fkey
  ON private.abuse_rate_limit_events IS
  'Automatically removes per-account abuse-rate-limit events when the Auth account is deleted.';
