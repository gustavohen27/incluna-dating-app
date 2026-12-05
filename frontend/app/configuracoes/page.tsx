import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DeleteAccountPanel } from "./delete-account-panel";
import { BlockedProfilesSettings } from "./blocked-profiles-settings";
import { signOut, changeAccountEmail } from "@/app/auth/actions";

const emailErrors: Record<string, string> = {
  validation: "Enter your new email address and current password.",
  same: "Your new email address must be different from the current one.",
  credentials: "The current password is incorrect.",
  generic: "Could not request the change. Check the email address and try again.",
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ email_error?: string; email_pending?: string; email_changed?: string; email_step?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect("/login");

  return (
    <main className="auth-page settings-page">
      <section className="auth-card auth-card-wide settings-card">
        <div className="profile-page-top">
          <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /><span>Incluna</span></Link>
          <Link className="profile-back" href="/" aria-label="Back to discovery" title="Back to discovery"><span aria-hidden="true">←</span></Link>
        </div>
        <span className="eyebrow">ACCOUNT CONTROLS</span>
        <h1>Settings</h1>
        <p className="auth-description">Manage your account and find important information about your data.</p>
        <div className="settings-account-summary">
          <span>Signed-in account</span>
          <strong>{user.email ?? "Email unavailable"}</strong>
        </div>
        <section className="settings-security-section" aria-labelledby="email-change-title">
          <h2 id="email-change-title">Change email</h2>
          <p className="auth-description">To protect your account, confirm your current password. The change will only be completed after the confirmation emails sent by Supabase to both email addresses.</p>
          {params.email_error && <p className="auth-error" role="alert">{emailErrors[params.email_error] ?? emailErrors.generic}</p>}
          {params.email_pending === "1" && <p className="profile-success" role="status">Request sent. Check the inboxes for your old and new email addresses to confirm the change.</p>}
          {params.email_step === "1" && <p className="profile-success" role="status">First confirmation received. Now use the link sent to the other email address to complete the change.</p>}
          {params.email_changed === "1" && <p className="profile-success" role="status">Confirmation processed. If the change is not complete yet, check the other email address.</p>}
          <form action={changeAccountEmail} className="auth-form">
            <label htmlFor="new_email">New email</label>
            <input id="new_email" name="new_email" type="email" autoComplete="email" maxLength={320} required />
            <label htmlFor="current_password">Current password</label>
            <input id="current_password" name="current_password" type="password" autoComplete="current-password" required />
            <button type="submit">Request change</button>
          </form>
        </section>
        <BlockedProfilesSettings cacheKey={user.id} />
        <DeleteAccountPanel />
        <div className="settings-footer-links">
          <Link href="/perfil">Back to my profile</Link>
          <form action={signOut}><button type="submit">Sign out</button></form>
        </div>
      </section>
    </main>
  );
}
