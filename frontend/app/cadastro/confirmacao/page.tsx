import Link from "next/link";
import { resendSignupConfirmation } from "@/app/auth/actions";

export default async function ConfirmationPage({ searchParams }: { searchParams: Promise<{ sent?: string }> }) {
  const { sent } = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">◉ incluna</Link>
        <span className="eyebrow">QUASE LÁ</span>
        <h1>Confira seu e-mail.</h1>
        <p className="auth-description">Enviamos as instruções para confirmar seu cadastro. Se a mensagem não chegou, você pode solicitar outro envio abaixo.</p>
        {sent === "1" && <p className="profile-success" role="status">Se o endereço puder receber uma confirmação, enviaremos uma nova mensagem.</p>}
        <form action={resendSignupConfirmation} className="auth-form">
          <label htmlFor="email">E-mail usado no cadastro</label>
          <input id="email" name="email" type="email" autoComplete="email" maxLength={320} required />
          <button type="submit">Reenviar confirmação</button>
        </form>
        <Link className="auth-primary-link auth-confirm-login-link" href="/login">Ir para o login</Link>
      </section>
    </main>
  );
}
