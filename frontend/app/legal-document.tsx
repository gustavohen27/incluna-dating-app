import Link from "next/link";
import type { ReactNode } from "react";

export function LegalDocument({
  title,
  eyebrow,
  children,
}: {
  title: string;
  eyebrow: string;
  children: ReactNode;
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
        <p className="legal-draft-notice">
          Documento preliminar do protótipo. Ainda depende de revisão jurídica e de confirmação das práticas operacionais antes de qualquer lançamento público.
        </p>
        <div className="legal-body">{children}</div>
        <p className="legal-version">Rascunho de trabalho · 1º de dezembro de 2026 · Versão técnica de consentimento: 2026-12-draft-2</p>
        <nav className="legal-navigation" aria-label="Documentos legais">
          <Link href="/termos">Termos de Uso</Link>
          <Link href="/privacidade">Política de Privacidade</Link>
          <Link href="/">Voltar ao início</Link>
        </nav>
      </article>
    </main>
  );
}
