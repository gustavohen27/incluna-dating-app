import Link from "next/link";
import type { ReactNode } from "react";

export function LegalDocument({
  title,
  eyebrow,
  children,
  version,
}: {
  title: string;
  eyebrow: string;
  children: ReactNode;
  version: string;
}) {
  return (
    <main className="auth-page legal-page">
      <article className="auth-card auth-card-wide legal-card">
        <div className="legal-top">
          <Link className="auth-brand" href="/">◉ incluna</Link>
          <Link className="profile-back" href="/configuracoes" aria-label="Back" title="Back">←</Link>
        </div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <div className="legal-body">{children}</div>
        <p className="legal-version">Document version: {version}</p>
        <nav className="legal-navigation" aria-label="Legal documents">
          <Link href="/termos">Terms of Use</Link>
          <Link href="/privacidade">Privacy Policy</Link>
          <Link href="/">Back to home</Link>
        </nav>
      </article>
    </main>
  );
}
