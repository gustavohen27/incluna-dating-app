"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function confirmSignupEmail(formData: FormData) {
  const tokenHash = String(formData.get("token_hash") ?? "").trim();

  // Supabase TokenHash is a SHA-256 hex digest. Never accept an arbitrary URL
  // or redirect target from this public confirmation form.
  if (!/^[a-f0-9]{64}$/i.test(tokenHash)) {
    redirect("/auth/confirm?error=invalid");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: "email",
  });

  if (error) {
    redirect("/auth/confirm?error=invalid");
  }

  const cookieStore = await cookies();
  cookieStore.delete("incluna_signup_email");
  redirect("/");
}
