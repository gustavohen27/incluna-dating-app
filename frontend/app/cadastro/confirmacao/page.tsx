import Link from "next/link";
import { cookies } from "next/headers";
import { resendSignupConfirmation } from "@/app/auth/actions";

export default async function ConfirmationPage({ searchParams }: { searchParams: Promise<{ sent?: string; pending?: string }> }) {
  const { sent, pending } = await searchParams;
  const email = (await cookies()).get("incluna_signup_email")?.value ?? "";
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">
          <img src="/incluna-logo.svg" alt="" />
          <span>Incluna</span>
        </Link>
        <span className="eyebrow">ALMOST THERE</span>
        <h1>Confira Seu E-mail</h1>
        <p className="auth-description">{pending === "1" ? "Your account has been created, but your email has not been confirmed yet. You do not need to create another account: request a new link below and confirm the same email address." : "We sent the account confirmation instructions to the email address below. If the message did not arrive, you can request another one."}</p>
        {email ? <p className="auth-confirm-email" aria-label="Email address used during sign-up">{email}</p> : <p className="auth-legal-note">The email address used during sign-up is not available in this browser. Return to sign-up to start again.</p>}
        {sent === "1" && <p className="profile-success" role="status">If the address can receive a confirmation, we will send a new message.</p>}
        <form action={resendSignupConfirmation} className="auth-form">
          <button type="submit" disabled={!email}>Resend confirmation</button>
        </form>
        <Link className="auth-primary-link auth-confirm-login-link" href="/login">Ir para o login</Link>
      </section>
    </main>
  );
}
