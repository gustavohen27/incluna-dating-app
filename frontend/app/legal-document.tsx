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
          <Link className="profile-back" href="/configuracoes" aria-label="Voltar" title="Voltar">←</Link>
        </div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        <div className="legal-body">{children}</div>
        <p className="legal-version">Versão do documento: {version}</p>
        <nav className="legal-navigation" aria-label="Documentos legais">
          <Link href="/termos">Termos de Uso</Link>
          <Link href="/privacidade">Política de Privacidade</Link>
          <Link href="/">Voltar ao início</Link>
        </nav>
      </article>
    </main>
  );
}
