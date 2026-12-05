import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { updateRecoveredPassword } from "@/app/auth/actions";
import { PASSWORD_HELP_TEXT } from "@/lib/auth/password-policy";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const amr = claimsData?.claims?.amr;
  const isRecoverySession = Array.isArray(amr) && amr.some(
    (entry) => typeof entry === "object" && entry !== null && "method" in entry && entry.method === "recovery",
  );
  if (userError || claimsError || !user || !isRecoverySession) redirect("/login?error=credentials");
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">◉ Incluna</Link>
        <span className="eyebrow">NEW PASSWORD</span>
        <h1>Create a new password.</h1>
        <p className="auth-description">Choose a secure password that meets all the requirements.</p>
        {error === "validation" && <p className="auth-error" role="alert">Both password fields must meet all the requirements and match.</p>}
        {error === "same_password" && <p className="auth-error" role="alert">Your new password must be different from your current password. Choose another password and try again.</p>}
        {error === "generic" && <p className="auth-error" role="alert">We could not update your password. If the problem continues, request a new link.</p>}
        <form action={updateRecoveredPassword} className="auth-form">
          <label htmlFor="password">New password</label>
          <input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required />
          <small>{PASSWORD_HELP_TEXT}</small>
          <label htmlFor="password_confirmation">Confirm new password</label>
          <input id="password_confirmation" name="password_confirmation" type="password" autoComplete="new-password" minLength={12} required />
          <button type="submit">Save new password</button>
        </form>
      </section>
    </main>
  );
}
