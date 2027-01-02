import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import RecommendationsView from "./recommendations-view";

export default async function RecommendationsPage() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect("/login");
  const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
  if (profileError) throw new Error("Could not securely verify your profile.");
  const profile = (profileRows ?? [])[0] as {
    id: number;
    data: Record<string, unknown> | null;
  } | undefined;
  if (!profile) redirect("/onboarding");
  return <RecommendationsView ownProfileId={Number(profile.id)} ownProfileData={(profile.data ?? {}) as Record<string, unknown>} />;
}
