import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PassedProfilesView from "./passed-profiles-view";

export default async function PassedProfilesPage() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
  if (profileError) throw new Error("Could not securely verify your profile.");
  const profile = (profileRows ?? [])[0] as { id: number } | undefined;
  if (!profile) redirect("/onboarding");

  return <PassedProfilesView />;
}
