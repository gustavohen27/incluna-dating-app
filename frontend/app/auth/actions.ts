"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/auth/constants";
import { isPasswordValid } from "@/lib/auth/password-policy";

function safeErrorCode(message: string, code?: string): string {
  if (code === "weak_password") return "weak_password";
  if (code === "email_not_confirmed") return "unconfirmed";
  const normalized = message.toLowerCase();
  if (normalized.includes("weak_password") || normalized.includes("weak password")) return "weak_password";
  if (normalized.includes("valid invitation code")) return "invite";
  if (normalized.includes("email_not_confirmed") || normalized.includes("email not confirmed")) return "unconfirmed";
  if (normalized.includes("invalid login credentials")) return "credentials";
  return "generic";
}

function siteUrl() {
  const configuredUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredUrl) {
    const normalizedUrl = /^[a-z][a-z\d+.-]*:\/\//i.test(configuredUrl) ? configuredUrl : `https://${configuredUrl}`;
    const parsedUrl = new URL(normalizedUrl);
    if (parsedUrl.protocol === "https:" || (process.env.NODE_ENV !== "production" && parsedUrl.protocol === "http:")) {
      return parsedUrl.origin;
    }
  }

  if (process.env.NODE_ENV === "development") return "http://localhost:3000";
  throw new Error("NEXT_PUBLIC_SITE_URL must be configured with the canonical HTTPS site origin.");
}

export async function signIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) redirect("/login?error=generic");
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    const errorCode = safeErrorCode(error.message, error.code);
    if (errorCode === "unconfirmed") {
      const cookieStore = await cookies();
      cookieStore.set("incluna_signup_email", email, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24,
      });
      redirect("/cadastro/confirmacao?pending=1");
    }
    redirect(`/login?error=${errorCode}`);
  }
  const { error: verificationError } = await supabase.rpc("sync_my_profile_email_verification");
  if (verificationError) redirect("/login?error=generic");
  redirect("/");
}

export async function signUp(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const adult = formData.get("adult_declaration") === "on";
  const terms = formData.get("terms_accepted") === "on";
  const privacy = formData.get("privacy_accepted") === "on";
  if (!email || !isPasswordValid(password) || !adult || !terms || !privacy) {
    redirect("/cadastro?error=validation");
  }
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email, password,
    options: {
      emailRedirectTo: new URL("/auth/callback?next=/onboarding", siteUrl()).toString(),
      data: { adult_declaration: true, terms_accepted: true, privacy_accepted: true, terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION },
    },
  });
  if (error) redirect(`/cadastro?error=${safeErrorCode(error.message)}`);
  if (data.session) redirect("/");
  const cookieStore = await cookies();
  cookieStore.set("incluna_signup_email", email, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 });
  redirect("/cadastro/confirmacao");
}

export async function signOut() {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  if (error) redirect("/login?error=signout");
  redirect("/login");
}

export async function requestPasswordReset(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email || email.length > 320) redirect("/recuperar-senha?sent=1");
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: new URL("/auth/callback?next=/redefinir-senha", siteUrl()).toString(),
  });
  redirect("/recuperar-senha?sent=1");
}

export async function updateRecoveredPassword(formData: FormData) {
  const password = String(formData.get("password") ?? "");
  const confirmation = String(formData.get("password_confirmation") ?? "");
  if (!isPasswordValid(password) || password !== confirmation) {
    redirect("/redefinir-senha?error=validation");
  }
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const amr = claimsData?.claims?.amr;
  const isRecoverySession = Array.isArray(amr) && amr.some(
    (entry) => typeof entry === "object" && entry !== null && "method" in entry && entry.method === "recovery",
  );
  if (userError || claimsError || !user || !isRecoverySession) redirect("/login?error=credentials");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password" || error.message.toLowerCase().includes("different from the old password")) {
      redirect("/redefinir-senha?error=same_password");
    }
    redirect("/redefinir-senha?error=generic");
  }
  const { error: revokeError } = await supabase.auth.signOut({ scope: "global" });
  if (revokeError) redirect("/login?error=signout");
  redirect("/login?password_changed=1");
}

export async function changeAccountEmail(formData: FormData) {
  const newEmail = String(formData.get("new_email") ?? "").trim().toLowerCase();
  const password = String(formData.get("current_password") ?? "");
  if (!newEmail || newEmail.length > 320 || !password) redirect("/configuracoes?email_error=validation");
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user?.email) redirect("/login");
  if (newEmail === user.email.toLowerCase()) redirect("/configuracoes?email_error=same");
  const { error: reauthError } = await supabase.auth.signInWithPassword({ email: user.email, password });
  if (reauthError) redirect("/configuracoes?email_error=credentials");
  const { error } = await supabase.auth.updateUser({ email: newEmail }, {
    emailRedirectTo: new URL("/auth/callback?next=/configuracoes?email_changed=1", siteUrl()).toString(),
  });
  if (error) redirect("/configuracoes?email_error=generic");
  redirect("/configuracoes?email_pending=1");
}

export async function resendSignupConfirmation() {
  const cookieStore = await cookies();
  const email = (cookieStore.get("incluna_signup_email")?.value ?? "").trim().toLowerCase();
  if (email && email.length <= 320) {
    const supabase = await createClient();
    await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: new URL("/auth/callback?next=/", siteUrl()).toString() },
    });
  }
  redirect("/cadastro/confirmacao?sent=1");
}
