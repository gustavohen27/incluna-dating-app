import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import DiscoveryView from "./discovery-view";

export default async function HomePage() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) redirect("/login");

  const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
  if (profileError) throw new Error("We could not safely verify your profile.");
  const profile = (profileRows ?? [])[0];
  if (!profile) redirect("/onboarding");
  return <DiscoveryView />;
}
