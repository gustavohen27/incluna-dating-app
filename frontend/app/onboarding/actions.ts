"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const CITIES = [
  "Brasília", "Washington", "Moscow", "Beijing", "Tokyo",
  "Sydney", "Paris", "Berlin", "Ciudad De Mexico", "Toronto",
] as const;

const LOOKING_FOR = [
  "life partner", "marriage", "dating", "friendship", "mutual connection",
] as const;

const RELATIONSHIP_STATUS = [
  "single", "widowed", "married", "dating someone", "divorced",
] as const;

export async function saveOnboardingProfile(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const ageValue = Number(formData.get("age"));
  const city = String(formData.get("city") ?? "");
  const lookingFor = String(formData.get("looking_for") ?? "");
  const relationshipStatus = String(formData.get("relationship_status") ?? "");

  if (
    name.length < 2 ||
    name.length > 80 ||
    !Number.isInteger(ageValue) ||
    ageValue < 18 ||
    ageValue > 100 ||
    !CITIES.includes(city as (typeof CITIES)[number]) ||
    !LOOKING_FOR.includes(lookingFor as (typeof LOOKING_FOR)[number]) ||
    !RELATIONSHIP_STATUS.includes(relationshipStatus as (typeof RELATIONSHIP_STATUS)[number])
  ) {
    redirect("/onboarding?error=validation");
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  const { data: existingProfile, error: lookupError } = await supabase
    .from("people")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (lookupError) redirect("/onboarding?error=generic");
  if (existingProfile) redirect("/");

  // user_id is intentionally omitted: the database default auth.uid() and
  // the existing INSERT RLS policy bind this row to the authenticated account.
  const { error } = await supabase.from("people").insert({
    data: {
      Name: name,
      Age: ageValue,
      City: city,
      "Looking for": lookingFor,
      "Relationship status": relationshipStatus,
    },
  });

  if (error) {
    // A concurrent submission may have created the profile already.
    const { data: profileAfterInsert } = await supabase
      .from("people")
      .select("id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (profileAfterInsert) redirect("/");
    redirect("/onboarding?error=generic");
  }

  redirect("/");
}
