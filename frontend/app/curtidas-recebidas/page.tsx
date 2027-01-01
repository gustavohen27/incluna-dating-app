import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import RelationshipListView from "@/app/components/relationship-list-view";

export default async function Page() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect("/login");
  const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
  if (profileError) throw new Error("We could not safely verify your profile.");
  const profile = (profileRows ?? [])[0] as { id: number } | undefined;
  if (!profile) redirect("/onboarding");
  return <RelationshipListView kind="incoming" ownProfileId={Number(profile.id)} />;
}
