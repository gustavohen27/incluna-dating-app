import Link from "next/link";
import { signIn } from "@/app/auth/actions";

const messages: Record<string, string> = {
  account_deleted: "Sua conta foi excluída. Você saiu do Incluna.",
  credentials: "E-mail ou senha incorretos.",
  weak_password: "Sua senha não atende mais aos requisitos de segurança atuais. Use “Esqueci minha senha” para criar uma nova senha que cumpra as regras atualizadas.",
  unconfirmed: "Confirme seu e-mail antes de entrar.",
  signout: "Não foi possível confirmar a saída da conta. Tente novamente.",
  generic: "Não foi possível entrar. Confira os dados e tente novamente.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; account_deleted?: string; password_changed?: string }>;
}) {
  const { error, account_deleted, password_changed } = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /> <span>Incluna</span></Link>
        <span className="eyebrow">BEM-VINDO DE VOLTA</span>
        <h1>Entre na sua conta.</h1>
        <p className="auth-description">Continue sua jornada por conexões com mais significado.</p>
        {account_deleted === "1" && <p className="profile-success" role="status">{messages.account_deleted}</p>}
        {password_changed === "1" && <p className="profile-success" role="status">Senha atualizada. Entre novamente com sua nova senha.</p>}
        {error && <p className="auth-error" role="alert">{messages[error] ?? messages.generic}</p>}
        <form action={signIn} className="auth-form">
          <label htmlFor="email">E-mail</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
          <label htmlFor="password">Senha</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
          <div className="auth-inline-link"><Link href="/recuperar-senha">Esqueci minha senha</Link></div>
          <button type="submit">Entrar</button>
        </form>
        <p className="auth-switch">Ainda não tem uma conta? <Link href="/cadastro">Criar conta</Link></p>
        <nav className="auth-legal-links" aria-label="Documentos legais"><Link href="/termos">Termos de uso</Link><Link href="/privacidade">Política de privacidade</Link></nav>
        <Link className="auth-back" href="/">Voltar ao início</Link>
      </section>
    </main>
  );
}
