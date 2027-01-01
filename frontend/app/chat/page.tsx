import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ChatView } from "./chat-view";

export default async function ChatPage() {
  // Gate the chat on the server so unauthenticated visitors never receive
  // the protected chat shell before the browser-side auth check runs.
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  const { data: activeSession, error: sessionError } = await supabase.rpc("session_is_active");

  if (error || !user || sessionError || activeSession !== true) redirect("/login?next=/chat");

  return <ChatView />;
}
