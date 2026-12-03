import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import PassedProfilesView from "./passed-profiles-view";

export default async function PassedProfilesPage() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) redirect("/login");

  const { data: profile, error: profileError } = await supabase
    .from("people")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError) throw new Error("Não foi possível verificar seu perfil com segurança.");
  if (!profile) redirect("/onboarding");

  return <PassedProfilesView />;
}
