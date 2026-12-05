import Link from "next/link";

type AuthErrorPageProps = {
  searchParams: Promise<{ reason?: string; flow?: string }>;
};

export default async function AuthErrorPage({ searchParams }: AuthErrorPageProps) {
  const { reason, flow } = await searchParams;
  const isRecovery = flow === "recovery";
  const isExpired = reason === "expired";
  const isInvalid = reason === "invalid";

  const title = isRecovery
    ? isExpired ? "This link has expired." : isInvalid ? "This link is no longer valid." : "Could not validate the link."
    : "Could not confirm.";

  const description = isRecovery
    ? isExpired
      ? "The recovery link has expired. Request a new email and open the latest link."
      : isInvalid
        ? "This link has already been used or can no longer be validated. Request a new recovery email."
        : "Could not validate the link. You can request a new recovery email."
    : "The link may have expired or already been used. Request a new confirmation email or try signing in again.";

  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">◉ Incluna</Link>
        <span className="eyebrow">AUTHENTICATION</span>
        <h1>{title}</h1>
        <p className="auth-description">{description}</p>
        {isRecovery && <Link className="auth-primary-link" href="/recuperar-senha">Request a new recovery link</Link>}
        <Link className={isRecovery ? "auth-back" : "auth-primary-link"} href="/login">Back to sign in</Link>
      </section>
    </main>
  );
}
