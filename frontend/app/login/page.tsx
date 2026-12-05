import Link from "next/link";
import { signIn } from "@/app/auth/actions";

const messages: Record<string, string> = {
  account_deleted: "Your account has been deleted. You have been signed out of Incluna.",
  credentials: "Incorrect email or password.",
  weak_password: "Your password no longer meets the current security requirements. Use “Forgot password?” to create a new password that meets the updated rules.",
  unconfirmed: "Please confirm your email address before signing in.",
  signout: "We could not confirm that you signed out. Please try again.",
  generic: "We could not sign you in. Check your details and try again.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; account_deleted?: string; password_changed?: string }>;
}) {
  const { error, account_deleted, password_changed } = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /> <span>Incluna</span></Link>
        <span className="eyebrow">WELCOME BACK</span>
        <h1>Sign in to your account.</h1>
        <p className="auth-description">Continue your journey toward more meaningful connections.</p>
        {account_deleted === "1" && <p className="profile-success" role="status">{messages.account_deleted}</p>}
        {password_changed === "1" && <p className="profile-success" role="status">Password updated. Sign in again with your new password.</p>}
        {error && <p className="auth-error" role="alert">{messages[error] ?? messages.generic}</p>}
        <form action={signIn} className="auth-form">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
          <div className="auth-inline-link"><Link href="/recuperar-senha">Forgot password?</Link></div>
          <button type="submit">Sign in</button>
        </form>
        <p className="auth-switch">Do not have an account yet? <Link href="/cadastro">Create an account</Link></p>
        <nav className="auth-legal-links" aria-label="Legal documents"><Link href="/termos">Terms of Use</Link><Link href="/privacidade">Privacy Policy</Link></nav>
        <Link className="auth-back" href="/">Back to home</Link>
      </section>
    </main>
  );
}
