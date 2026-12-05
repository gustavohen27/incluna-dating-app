import Link from "next/link";
import { cookies } from "next/headers";
import { resendSignupConfirmation } from "@/app/auth/actions";

export default async function ConfirmationPage({ searchParams }: { searchParams: Promise<{ sent?: string; pending?: string }> }) {
  const { sent, pending } = await searchParams;
  const email = (await cookies()).get("incluna_signup_email")?.value ?? "";
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">
          <img src="/incluna-logo.svg" alt="" />
          <span>Incluna</span>
        </Link>
        <span className="eyebrow">QUASE LÁ</span>
        <h1>Confira Seu E-mail</h1>
        <p className="auth-description">{pending === "1" ? "Sua conta já foi criada, mas o e-mail ainda não foi confirmado. Você não precisa criar outra conta: solicite um novo link abaixo e confirme o mesmo endereço." : "Enviamos as instruções para confirmar o cadastro no endereço abaixo. Se a mensagem não chegou, você pode solicitar outro envio."}</p>
        {email ? <p className="auth-confirm-email" aria-label="E-mail informado no cadastro">{email}</p> : <p className="auth-legal-note">O endereço usado no cadastro não está disponível neste navegador. Volte ao cadastro para iniciar novamente.</p>}
        {sent === "1" && <p className="profile-success" role="status">Se o endereço puder receber uma confirmação, enviaremos uma nova mensagem.</p>}
        <form action={resendSignupConfirmation} className="auth-form">
          <button type="submit" disabled={!email}>Reenviar confirmação</button>
        </form>
        <Link className="auth-primary-link auth-confirm-login-link" href="/login">Ir para o login</Link>
      </section>
    </main>
  );
}
