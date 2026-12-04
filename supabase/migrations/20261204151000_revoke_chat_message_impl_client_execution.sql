-- Keep the internal chat implementation callable only by its owner.
-- Public clients must go through the validated public send_message RPC.
REVOKE ALL ON FUNCTION private.send_message_impl(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
