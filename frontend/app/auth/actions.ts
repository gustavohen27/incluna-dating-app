"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { MIN_PASSWORD_LENGTH, TERMS_VERSION } from "@/lib/auth/constants";

function safeErrorCode(message: string): string {
  const normalized = message.toLowerCase();

  if (normalized.includes("valid invitation code")) return "invite";
  // Do not reveal whether an email is registered or confirmed.
  if (normalized.includes("invalid login credentials") || normalized.includes("email not confirmed")) return "credentials";
  return "generic";
}

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) redirect("/login?error=generic");

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) redirect(`/login?error=${safeErrorCode(error.message)}`);
  redirect("/");
}

export async function signUp(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const inviteCode = String(formData.get("invite_code") ?? "");
  const adult = formData.get("adult_declaration") === "on";
  const terms = formData.get("terms_accepted") === "on";
  const privacy = formData.get("privacy_accepted") === "on";

  if (!email || password.length < MIN_PASSWORD_LENGTH || !inviteCode || !adult || !terms || !privacy) {
    redirect("/cadastro?error=validation");
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: new URL("/auth/callback?next=/", siteUrl).toString(),
      data: {
        adult_declaration: true,
        terms_accepted: true,
        privacy_accepted: true,
        terms_version: TERMS_VERSION,
        invite_code: inviteCode,
      },
    },
  });

  if (error) redirect(`/cadastro?error=${safeErrorCode(error.message)}`);
  if (data.session) redirect("/");
  redirect("/cadastro/confirmacao");
}

export async function signOut() {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();

  // Never report a successful logout when Auth could not confirm revocation.
  if (error) redirect("/login?error=signout");
  redirect("/login");
}
