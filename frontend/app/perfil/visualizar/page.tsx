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

  const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
  if (profileError) {
    console.error("Could not securely load your profile preview", {
      code: profileError.code,
      message: profileError.message,
      details: profileError.details,
      hint: profileError.hint,
    });
    throw new Error("Could not securely load your profile.");
  }

  const profile = (profileRows ?? [])[0] as {
    id: number;
    data: Record<string, unknown> | null;
    visibility: Record<string, string> | null;
    is_verified: boolean | null;
  } | undefined;
  if (!profile) redirect("/onboarding");

  const data = (profile.data ?? {}) as Record<string, unknown>;
  const visibility = (profile.visibility ?? {}) as Record<string, string>;
  const { data: photos, error: photosError } = await supabase.from("profile_photos")
    .select("id, position")
    .eq("profile_id", profile.id)
    .order("position", { ascending: true });
  if (photosError) throw new Error("Could not load your photos.");

  const fields = PROFILE_FIELDS.flatMap((field) => {
    const value = data[field.key];
    if ((typeof value !== "string" || !value.trim() || value === "Don't know") && typeof value !== "number") return [];
    return [{ field, value: value as string | number, visibility: visibility[field.id] === "public" ? "public" as const : "private" as const }];
  });
  const name = typeof data.Name === "string" && data.Name.trim() ? data.Name : "Your profile";
  const age = typeof data.Age === "number" || typeof data.Age === "string" ? data.Age : null;
  return <ProfileViewer name={name} age={age} verified={profile.is_verified === true} bio={typeof data.Bio === "string" ? data.Bio : null} ownProfile photos={(photos ?? []).map((photo) => ({
    src: "/api/profile-photos/" + photo.id,
    label: "Your profile photo " + (photo.position + 1),
  }))} fields={fields} />;
}
