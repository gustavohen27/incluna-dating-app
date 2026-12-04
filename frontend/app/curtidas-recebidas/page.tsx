import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import RelationshipListView from "@/app/components/relationship-list-view";

export default async function Page() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect("/login");
  const { data: profile, error: profileError } = await supabase.from("people").select("id").eq("user_id", user.id).maybeSingle();
  if (profileError) throw new Error("Não foi possível verificar seu perfil com segurança.");
  if (!profile) redirect("/onboarding");
  return <RelationshipListView kind="incoming" ownProfileId={Number(profile.id)} />;
}
