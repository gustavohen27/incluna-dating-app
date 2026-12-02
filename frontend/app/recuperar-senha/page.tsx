import Link from "next/link";
import { requestPasswordReset } from "@/app/auth/actions";

export default async function RecoverPasswordPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">◉ incluna</Link>
        <span className="eyebrow">RECUPERAR ACESSO</span>
        <h1>Esqueceu sua senha?</h1>
        <p className="auth-description">Informe o e-mail usado no cadastro. Se houver uma conta elegível, enviaremos um link para criar uma nova senha.</p>
        {sent === "1" && <p className="profile-success" role="status">Se o endereço estiver cadastrado, você receberá um e-mail com as próximas instruções. Confira também o spam.</p>}
        <form action={requestPasswordReset} className="auth-form">
          <label htmlFor="email">E-mail da conta</label>
          <input id="email" name="email" type="email" autoComplete="email" maxLength={320} required />
          <button type="submit">Enviar link de recuperação</button>
        </form>
        <Link className="auth-back" href="/login">Voltar ao login</Link>
      </section>
    </main>
  );
}
