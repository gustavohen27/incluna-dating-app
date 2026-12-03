import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PROFILE_FIELDS } from "@/lib/profile-fields";
import { ProfileViewer } from "../profile-viewer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type PublicProfile = { profile_id: number; public_data: Record<string, unknown> };
type PublicPhoto = { profile_id: number; photo_path: string; photo_position: number };

export default async function PublicProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: rawId } = await params;
  if (!/^[1-9][0-9]{0,14}$/.test(rawId)) notFound();
  const profileId = Number(rawId);
  if (!Number.isSafeInteger(profileId)) notFound();

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");
  const { data: sessionActive, error: sessionError } = await supabase.rpc("session_is_active");
  if (sessionError || sessionActive !== true) redirect("/login");

  const [{ data: profiles, error }, { data: photoRows, error: photosError }, { data: ownProfile }] = await Promise.all([
    supabase.rpc("discover_profiles_filtered", { p_filters: {} }),
    supabase.rpc("discover_profile_photos"),
    supabase.from("people").select("id, data").eq("user_id", user.id).maybeSingle(),
  ]);
  if (error || photosError) throw new Error("Não foi possível carregar este perfil com segurança.");
  const profile = ((profiles ?? []) as PublicProfile[]).find((item) => item.profile_id === profileId);
  if (!profile) notFound();

  const fields = PROFILE_FIELDS.flatMap((field) => {
    const value = profile.public_data[field.key];
    if ((typeof value !== "string" || !value.trim() || value === "Don't know") && typeof value !== "number") return [];
    return [{ field, value: value as string | number }];
  });
  const photos = ((photoRows ?? []) as PublicPhoto[])
    .filter((photo) => photo.profile_id === profileId)
    .sort((a, b) => a.photo_position - b.photo_position)
    .map((photo) => ({ src: "/api/discovery-photos?path=" + encodeURIComponent(photo.photo_path), label: "Foto do perfil" }));
  const data = (ownProfile?.data ?? {}) as Record<string, unknown>;
  const name = typeof profile.public_data.Name === "string" ? profile.public_data.Name : "Perfil";
  const age = typeof profile.public_data.Age === "number" || typeof profile.public_data.Age === "string" ? profile.public_data.Age : null;
  const city = typeof profile.public_data.City === "string" ? profile.public_data.City : null;
  return <ProfileViewer name={name} age={age} city={city} photos={photos} fields={fields} ownProfile={false} />;
}
