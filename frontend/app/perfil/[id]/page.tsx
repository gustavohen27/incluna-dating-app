import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PROFILE_FIELDS } from "@/lib/profile-fields";
import { ProfileViewer } from "../profile-viewer";

export const metadata = { robots: { index: false, follow: false } };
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

  const { data: ownProfileRows, error: ownProfileError } = await supabase.rpc("get_my_profile");
  if (ownProfileError) {
    console.error("Could not securely identify your profile", {
      code: ownProfileError.code,
      message: ownProfileError.message,
      details: ownProfileError.details,
      hint: ownProfileError.hint,
    });
    throw new Error("Could not securely identify your profile.");
  }
  const ownProfile = (ownProfileRows ?? [])[0] as { id: number } | undefined;
  if (!ownProfile) redirect("/onboarding");

  const [
    { data: discoveryProfiles, error: discoveryError },
    { data: incomingLikes, error: incomingError },
    { data: matches, error: matchesError },
    { data: passedProfiles, error: passedError },
    { data: blockedProfiles, error: blockedError },
  ] = await Promise.all([
    supabase.rpc("discover_profiles_filtered", { p_filters: {} }),
    supabase.rpc("list_incoming_likes"),
    supabase.rpc("list_my_matches"),
    supabase.rpc("list_passed_profiles"),
    supabase.rpc("list_my_blocked_profiles"),
  ]);
  if (discoveryError || incomingError || matchesError || passedError || blockedError) {
    throw new Error("Could not securely load this profile.");
  }

  // Each RPC returns only the backend-approved public projection. Blocked profiles
  // are included only when the current user initiated that block.
  const profiles = [
    ...((discoveryProfiles ?? []) as PublicProfile[]),
    ...((incomingLikes ?? []) as PublicProfile[]),
    ...((matches ?? []) as PublicProfile[]),
    ...((passedProfiles ?? []) as PublicProfile[]),
    ...((blockedProfiles ?? []) as PublicProfile[]),
  ];
  const profile = profiles.find((item) => item.profile_id === profileId);
  if (!profile) notFound();

  // Fetch photos only for this already-authorized profile. The RPC permits
  // discovery candidates and profiles blocked by the current viewer.
  const { data: photoRows, error: photosError } = await supabase.rpc(
    "discover_profile_photos_for_profiles",
    { p_profile_ids: [profileId] }
  );
  if (photosError) throw new Error("Could not load this profile photos.");

  const { data: distanceRows, error: distanceError } = await supabase.rpc("get_profile_distances", { p_profile_ids: [profileId] });
  if (distanceError) throw new Error("Could not calculate the distance to this profile.");
  const distanceKm = ((distanceRows ?? []) as Array<{ profile_id: number; distance_km: number }>).find((item) => item.profile_id === profileId)?.distance_km ?? null;

  const fields = PROFILE_FIELDS.flatMap((field) => {
    const value = profile.public_data[field.key];
    if ((typeof value !== "string" || !value.trim() || value === "Don't know") && typeof value !== "number") return [];
    return [{ field, value: value as string | number }];
  });
  const photos = ((photoRows ?? []) as PublicPhoto[])
    .filter((photo) => photo.profile_id === profileId)
    .sort((a, b) => a.photo_position - b.photo_position)
    .map((photo) => ({ src: "/api/discovery-photos?path=" + encodeURIComponent(photo.photo_path), label: "Profile photo" }));
  const name = typeof profile.public_data.Name === "string" ? profile.public_data.Name : "Profile";
  const age = typeof profile.public_data.Age === "number" || typeof profile.public_data.Age === "string" ? profile.public_data.Age : null;
  return <ProfileViewer name={name} age={age} distanceKm={distanceKm} bio={typeof profile.public_data.Bio === "string" ? profile.public_data.Bio : null} verified={profile.public_data.Verified === true} photos={photos} fields={fields} ownProfile={false} profileId={profileId} ownProfileId={Number(ownProfile.id)} />;
}
