ALTER TABLE public.account_deletion_state
  ADD COLUMN IF NOT EXISTS deletion_attempt_id uuid,
  ADD COLUMN IF NOT EXISTS deletion_lease_until timestamptz;

COMMENT ON COLUMN public.account_deletion_state.deletion_attempt_id IS
  'Fencing token identifying the single active account-deletion worker.';
COMMENT ON COLUMN public.account_deletion_state.deletion_lease_until IS
  'Expiry of the active deletion worker lease; an expired lease can be reclaimed after a crashed invocation.';
