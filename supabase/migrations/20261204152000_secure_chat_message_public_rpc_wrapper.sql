-- The public RPC is the only client entry point. It runs as its owner
-- solely to invoke the private implementation, which validates auth.uid(),
-- active session, account state, match membership, blocks, and rate limits.
CREATE OR REPLACE FUNCTION public.send_message(
  p_conversation_id uuid,
  p_body text
)
RETURNS TABLE (
  id bigint,
  conversation_id uuid,
  sender_profile_id bigint,
  body text,
  created_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT * FROM private.send_message_impl(p_conversation_id, p_body);
$function$;

REVOKE ALL ON FUNCTION public.send_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_message(uuid, text) TO authenticated;
