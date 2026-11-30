-- Enable Row Level Security for the private invite configuration table.
-- Applied to production on 2026-11-30.
-- No policies are intentionally defined: anon/authenticated have no schema
-- USAGE or table privileges. The postgres-owned SECURITY DEFINER function
-- private.enforce_invite_code() accesses this table without FORCE ROW LEVEL SECURITY.

ALTER TABLE private.invite_config
ENABLE ROW LEVEL SECURITY;
