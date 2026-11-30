import Link from "next/link";

export default function AuthErrorPage() {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">◉ incluna</Link>
        <span className="eyebrow">AUTENTICAÇÃO</span>
        <h1>Não foi possível confirmar.</h1>
        <p className="auth-description">O link pode ter expirado ou já ter sido utilizado. Solicite uma nova confirmação ou tente entrar novamente.</p>
        <Link className="auth-primary-link" href="/login">Voltar ao login</Link>
      </section>
    </main>
  );
}
