-- Keep implementation helpers callable only by their owning database role.
-- Public API wrappers are SECURITY DEFINER and execute these helpers as their owner.
-- Trigger functions also execute as their owner, so no client EXECUTE grant is needed.

REVOKE ALL ON FUNCTION private.discover_profile_photos_for_profiles_impl(bigint[])
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION private.list_my_blocked_profiles_impl()
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION private.list_my_sent_likes_impl()
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION private.list_recommendation_candidates_impl(integer)
  FROM PUBLIC, anon, authenticated;

-- This helper updates both participants' read cursors and is only intended
-- for trusted internal restoration flows, never as a client-callable RPC.
REVOKE ALL ON FUNCTION private.mark_conversation_history_read_impl(uuid)
  FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
