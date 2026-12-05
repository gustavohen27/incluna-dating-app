import Link from "next/link";
import { signUp } from "@/app/auth/actions";
import { PASSWORD_HELP_TEXT } from "@/lib/auth/password-policy";

const messages: Record<string, string> = {
  validation: "Complete all fields, confirm the required agreements, and use a password that meets every requirement.",
  invite: "Invalid invitation code.",
  generic: "We couldn't complete your registration with these details. Check your information and try again.",
};

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  return (
    <main className="auth-page">
      <section className="auth-card auth-card-wide">
        <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /> <span>Incluna</span></Link>
        <span className="eyebrow">YOUR SPACE STARTS HERE</span>
        <h1>Create your account.</h1>
        <p className="auth-description">This experimental registration is currently available by invitation code only.</p>
        {error && <p className="auth-error" role="alert">{messages[error] ?? messages.generic}</p>}
        <form action={signUp} className="auth-form">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required />
          <small>{PASSWORD_HELP_TEXT}</small>
          <label htmlFor="invite_code">Invitation code</label>
          <input id="invite_code" name="invite_code" type="password" autoComplete="off" required />
          <div className="consent-list">
            <label className="consent-check"><input type="checkbox" name="adult_declaration" required /> I confirm that I am 18 years old or older.</label>
            <div className="consent-check">
              <input id="terms_accepted" type="checkbox" name="terms_accepted" required />
              <p><label htmlFor="terms_accepted">I have read and agree to the</label> <Link href="/termos">Terms of Use</Link>.</p>
            </div>
            <div className="consent-check">
              <input id="privacy_accepted" type="checkbox" name="privacy_accepted" required />
              <p><label htmlFor="privacy_accepted">I have read and agree to the</label> <Link href="/privacidade">Privacy Policy</Link>.</p>
            </div>
          </div>
          <button type="submit">Create account</button>
        </form>
        <p className="auth-switch">Already have an account? <Link href="/login">Sign in</Link></p>
        <Link className="auth-back" href="/">Back to home</Link>
      </section>
    </main>
  );
}
