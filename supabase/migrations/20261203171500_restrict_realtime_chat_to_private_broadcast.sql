-- Restrict the chat's Realtime receive policy to private Broadcast messages only.
-- Client-side INSERT remains intentionally unavailable: messages are emitted by trusted DB triggers.

DROP POLICY IF EXISTS "chat participants can receive private broadcasts"
  ON realtime.messages;

CREATE POLICY "chat participants can receive private broadcasts"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    extension = 'broadcast'
    AND private IS TRUE
    AND private.can_access_conversation_topic_impl(topic)
  );
