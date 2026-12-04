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
    ? isExpired ? "Este link expirou." : isInvalid ? "Este link não é mais válido." : "Não foi possível validar o link."
    : "Não foi possível confirmar.";

  const description = isRecovery
    ? isExpired
      ? "O link de recuperação expirou. Solicite um novo e-mail e abra o link mais recente."
      : isInvalid
        ? "O link já foi utilizado ou não pode mais ser validado. Solicite um novo e-mail de recuperação."
        : "Não foi possível concluir a validação do link. Você pode solicitar um novo e-mail de recuperação."
    : "O link pode ter expirado ou já ter sido utilizado. Solicite uma nova confirmação ou tente entrar novamente.";

  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">◉ incluna</Link>
        <span className="eyebrow">AUTENTICAÇÃO</span>
        <h1>{title}</h1>
        <p className="auth-description">{description}</p>
        {isRecovery && <Link className="auth-primary-link" href="/recuperar-senha">Solicitar novo link de recuperação</Link>}
        <Link className={isRecovery ? "auth-back" : "auth-primary-link"} href="/login">Voltar ao login</Link>
      </section>
    </main>
  );
}
