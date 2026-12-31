"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const LOOKING_FOR = [
  "life partner", "marriage", "dating", "friendship", "mutual connection",
] as const;

const RELATIONSHIP_STATUS = [
  "single", "widowed", "married", "dating someone", "divorced",
] as const;

export async function saveOnboardingProfile(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const ageValue = Number(formData.get("age"));
  const city = String(formData.get("city") ?? "").trim();
  const latitudeValue = String(formData.get("location_latitude") ?? "").trim();
  const longitudeValue = String(formData.get("location_longitude") ?? "").trim();
  const latitude = Number(latitudeValue);
  const longitude = Number(longitudeValue);
  const locationState = String(formData.get("location_state") ?? "").trim();
  const countryCode = String(formData.get("location_country_code") ?? "").trim().toUpperCase();
  const locationSource = String(formData.get("location_source") ?? "");
  const lookingFor = String(formData.get("looking_for") ?? "");
  const relationshipStatus = String(formData.get("relationship_status") ?? "");

  if (
    name.length < 2 ||
    name.length > 80 ||
    !Number.isInteger(ageValue) ||
    ageValue < 18 ||
    ageValue > 100 ||
    (city.length > 0 && (city.length < 2 || city.length > 100)) ||
    (locationSource !== "" && (city.length < 2 || city.length > 100 || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180 || locationState.length < 2 || locationState.length > 80 || !/^[A-Z]{2}$/.test(countryCode) || !["gps", "manual"].includes(locationSource))) ||
    !LOOKING_FOR.includes(lookingFor as (typeof LOOKING_FOR)[number]) ||
    !RELATIONSHIP_STATUS.includes(relationshipStatus as (typeof RELATIONSHIP_STATUS)[number])
  ) {
    redirect("/onboarding?error=validation");
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  const { error: verificationError } = await supabase.rpc("sync_my_profile_email_verification");
  if (verificationError) redirect("/onboarding?error=generic");

  const { data: existingProfile, error: lookupError } = await supabase
    .from("people")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (lookupError) redirect("/onboarding?error=generic");
  if (existingProfile) redirect("/");

  // Profile creation is restricted to a validated database RPC. Direct
  // INSERT/UPDATE/DELETE privileges on people are intentionally unavailable.
  const { error } = await supabase.rpc("create_my_profile", {
    p_name: name,
    p_age: ageValue,
    p_city: locationSource ? city : null,
    p_looking_for: lookingFor,
    p_relationship_status: relationshipStatus,
  });

  if (error) {
    // A concurrent submission may have created the profile already.
    const { data: profileAfterInsert } = await supabase
      .from("people")
      .select("id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profileAfterInsert) {
      const { error: syncError } = await supabase.rpc("sync_my_profile_email_verification");
      if (syncError) redirect("/onboarding?error=generic");
      redirect("/");
    }
    redirect("/onboarding?error=generic");
  }

  // The earlier sync runs before the profile exists. Sync again now so an
  // already-confirmed email is reflected on the newly created profile.
  const { error: postCreateVerificationError } = await supabase.rpc("sync_my_profile_email_verification");
  if (postCreateVerificationError) redirect("/onboarding?error=generic");

  if (locationSource) {
    const { error: locationError } = await supabase.rpc("save_my_profile_location", {
      p_latitude: latitude,
      p_longitude: longitude,
      p_city: city,
      p_state: locationState,
      p_country_code: countryCode,
      p_source: locationSource,
    });
    if (locationError) redirect("/perfil?location_error=save");
  }
  redirect("/");
}
