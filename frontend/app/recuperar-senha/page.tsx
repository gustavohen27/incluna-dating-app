import Link from "next/link";
import { requestPasswordReset } from "@/app/auth/actions";

export default async function RecoverPasswordPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">◉ Incluna</Link>
        <span className="eyebrow">ACCOUNT RECOVERY</span>
        <h1>Forgot your password?</h1>
        <p className="auth-description">Enter the email address you used to sign up. If an eligible account exists, we will send you a link to create a new password.</p>
        {sent === "1" && <p className="profile-success" role="status">If the address is registered, you will receive an email with the next steps. Please also check your spam folder.</p>}
        <form action={requestPasswordReset} className="auth-form">
          <label htmlFor="email">Account email</label>
          <input id="email" name="email" type="email" autoComplete="email" maxLength={320} required />
          <button type="submit">Send recovery link</button>
        </form>
        <Link className="auth-back" href="/login">Back to sign in</Link>
      </section>
    </main>
  );
}
