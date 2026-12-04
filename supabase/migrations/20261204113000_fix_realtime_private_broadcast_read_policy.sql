DROP POLICY IF EXISTS "chat participants can receive private broadcasts" ON realtime.messages;

CREATE POLICY "chat participants can receive private broadcasts"
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    extension = 'broadcast'
    AND private.can_access_conversation_topic_impl(topic)
  );
