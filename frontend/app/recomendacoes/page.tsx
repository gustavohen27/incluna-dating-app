import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import RecommendationsView from "./recommendations-view";

export default async function RecommendationsPage() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect("/login");
  const { data: profile, error: profileError } = await supabase.from("people").select("id, data").eq("user_id", user.id).maybeSingle();
  if (profileError) throw new Error("Não foi possível verificar seu perfil com segurança.");
  if (!profile) redirect("/onboarding");
  return <RecommendationsView ownProfileId={Number(profile.id)} ownProfileData={(profile.data ?? {}) as Record<string, unknown>} />;
}
