import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/auth/actions";
import { saveOnboardingProfile } from "./actions";
import { ProfileLocationPicker } from "@/app/components/profile-location-picker";

const LOOKING_FOR = [
  ["life partner", "Life partner"],
  ["marriage", "Marriage"],
  ["dating", "Dating"],
  ["friendship", "Friendship"],
  ["mutual connection", "Mutual connection"],
];

const RELATIONSHIP_STATUS = [
  ["single", "Single"],
  ["widowed", "Widowed"],
  ["married", "Married"],
  ["dating someone", "In a relationship"],
  ["divorced", "Divorced"],
];

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) redirect("/login");

  const { data: profile, error: profileError } = await supabase
    .from("people")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError) {
    throw new Error("We could not safely verify your profile.");
  }
  if (profile) redirect("/");

  return (
    <main className="auth-page onboarding-page">
      <section className="auth-card auth-card-wide onboarding-card">
        <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /> <span>Incluna</span></Link>
        <span className="eyebrow">YOUR SPACE STARTS HERE</span>
        <h1>Let us create your profile</h1>
        <p className="auth-description">
          We need a few basic details to set up your experience.
          You can complete your profile later.
        </p>

        {params.error === "validation" && (
          <p className="auth-error" role="alert">
            Please check the fields. Your age must be between 18 and 100, and all required options must be completed. Location is optional.
          </p>
        )}
        {params.error === "generic" && (
          <p className="auth-error" role="alert">
            We could not save your profile. Please try again.
          </p>
        )}

        <form action={saveOnboardingProfile} className="auth-form onboarding-form">
          <label htmlFor="name">What would you like to be called?</label>
          <input id="name" name="name" type="text" minLength={2} maxLength={80} autoComplete="name" required />

          <label htmlFor="age">Your age</label>
          <input id="age" name="age" type="number" min={18} max={100} required />

          <label htmlFor="looking_for">What are you looking for?</label>
          <select id="looking_for" name="looking_for" defaultValue="" required>
            <option value="" disabled>Select an option</option>
            {LOOKING_FOR.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>

          <label htmlFor="relationship_status">Your relationship status</label>
          <select id="relationship_status" name="relationship_status" defaultValue="" required>
            <option value="" disabled>Select an option</option>
            {RELATIONSHIP_STATUS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>

          <ProfileLocationPicker mode="onboarding" />

          <p className="onboarding-privacy">
            Your profile starts with private information. Nothing will be published automatically.
          </p>
          <button type="submit">Save and continue</button>
        </form>
        <form action={signOut} className="onboarding-signout">
          <button type="submit">Sign out</button>
        </form>
      </section>
    </main>
  );
}
