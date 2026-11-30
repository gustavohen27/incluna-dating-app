import Link from "next/link";

export default function ConfirmationPage() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">◉ incluna</Link>
        <span className="eyebrow">QUASE LÁ</span>
        <h1>Confira seu e-mail.</h1>
        <p className="auth-description">Se a confirmação de e-mail estiver habilitada, enviaremos uma mensagem para concluir o cadastro. Depois, volte ao Incluna para entrar.</p>
        <Link className="auth-primary-link" href="/login">Ir para o login</Link>
      </section>
    </main>
  );
}
