import Link from "next/link";
import { confirmSignupEmail } from "./actions";

export default async function ConfirmSignupPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; type?: string; error?: string }>;
}) {
  const { token_hash, type, error } = await searchParams;
  const validLink = type === "email" && typeof token_hash === "string" && /^[a-f0-9]{64}$/i.test(token_hash);

  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">
          <img src="/incluna-logo.svg" alt="" />
          <span>Incluna</span>
        </Link>
        <span className="eyebrow">CONFIRMAÇÃO DE CADASTRO</span>
        <h1>Confirme Seu E-mail</h1>
        {error === "invalid" ? (
          <>
            <p className="auth-description">Este link expirou, já foi utilizado ou não pode mais ser validado. Solicite uma nova confirmação para continuar.</p>
            <Link className="auth-primary-link" href="/cadastro/confirmacao?pending=1">Solicitar nova confirmação</Link>
          </>
        ) : validLink ? (
          <>
            <p className="auth-description">Seu endereço de e-mail está pronto para ser confirmado. Clique no botão abaixo para concluir. Você pode abrir esta página em uma nova aba; a confirmação não depende da aba em que o cadastro foi iniciado.</p>
            <form action={confirmSignupEmail} className="auth-form">
              <input type="hidden" name="token_hash" value={token_hash} />
              <button type="submit">Confirmar e-mail</button>
            </form>
          </>
        ) : (
          <>
            <p className="auth-description">Para confirmar seu cadastro, abra o link mais recente enviado por e-mail. Se necessário, solicite uma nova mensagem.</p>
            <Link className="auth-primary-link" href="/cadastro/confirmacao?pending=1">Ir para confirmação</Link>
          </>
        )}
        <Link className="auth-back" href="/login">Voltar ao login</Link>
      </section>
    </main>
  );
}
