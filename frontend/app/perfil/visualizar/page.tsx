import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PROFILE_FIELDS } from "@/lib/profile-fields";
import { ProfileViewer } from "../profile-viewer";

export const metadata = { robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function OwnProfilePreviewPage() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  const { data: profile, error } = await supabase.from("people")
    .select("id, data, visibility")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error("Não foi possível carregar seu perfil.");
  if (!profile) redirect("/onboarding");

  const data = (profile.data ?? {}) as Record<string, unknown>;
  const visibility = (profile.visibility ?? {}) as Record<string, string>;
  const { data: photos, error: photosError } = await supabase.from("profile_photos")
    .select("id, position")
    .eq("profile_id", profile.id)
    .order("position", { ascending: true });
  if (photosError) throw new Error("Não foi possível carregar suas fotos.");

  const fields = PROFILE_FIELDS.flatMap((field) => {
    const value = data[field.key];
    if ((typeof value !== "string" || !value.trim() || value === "Don't know") && typeof value !== "number") return [];
    return [{ field, value: value as string | number, visibility: visibility[field.id] === "public" ? "public" as const : "private" as const }];
  });
  const name = typeof data.Name === "string" && data.Name.trim() ? data.Name : "Seu perfil";
  const age = typeof data.Age === "number" || typeof data.Age === "string" ? data.Age : null;
  const city = typeof data.City === "string" && data.City.trim() ? data.City : null;

  return <ProfileViewer name={name} age={age} city={city} ownProfile photos={(photos ?? []).map((photo) => ({
    src: "/api/profile-photos/" + photo.id,
    label: "Foto do seu perfil " + (photo.position + 1),
  }))} fields={fields} />;
}
