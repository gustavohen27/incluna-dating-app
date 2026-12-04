import Link from "next/link";
import { signUp } from "@/app/auth/actions";
import { PASSWORD_HELP_TEXT } from "@/lib/auth/password-policy";

const messages: Record<string, string> = {
  validation: "Preencha todos os campos, confirme os consentimentos e use uma senha que cumpra todos os requisitos informados.",
  invite: "Código de convite inválido.",
  generic: "Não foi possível concluir o cadastro com esses dados. Verifique as informações e tente novamente.",
};

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  return (
    <main className="auth-page">
      <section className="auth-card auth-card-wide">
        <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /> <span>Incluna</span></Link>
        <span className="eyebrow">SEU ESPAÇO COMEÇA AQUI</span>
        <h1>Crie sua conta.</h1>
        <p className="auth-description">Cadastro experimental, disponível somente com código de convite.</p>
        {error && <p className="auth-error" role="alert">{messages[error] ?? messages.generic}</p>}
        <form action={signUp} className="auth-form">
          <label htmlFor="email">E-mail</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
          <label htmlFor="password">Senha</label>
          <input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required />
          <small>{PASSWORD_HELP_TEXT}</small>
          <label htmlFor="invite_code">Código de convite</label>
          <input id="invite_code" name="invite_code" type="password" autoComplete="off" required />
          <div className="consent-list">
            <label className="consent-check"><input type="checkbox" name="adult_declaration" required /> Declaro que tenho 18 anos ou mais.</label>
            <div className="consent-check">
              <input id="terms_accepted" type="checkbox" name="terms_accepted" required />
              <p><label htmlFor="terms_accepted">Li e aceito os</label> <Link href="/termos">Termos de uso</Link> (versão experimental).</p>
            </div>
            <div className="consent-check">
              <input id="privacy_accepted" type="checkbox" name="privacy_accepted" required />
              <p><label htmlFor="privacy_accepted">Li e aceito a</label> <Link href="/privacidade">Política de privacidade</Link> (versão experimental).</p>
            </div>
          </div>
          <p className="auth-legal-note">Os documentos legais ainda estão em revisão. Este cadastro não representa lançamento público do Incluna.</p>
          <button type="submit">Criar conta</button>
        </form>
        <p className="auth-switch">Já tem uma conta? <Link href="/login">Entrar</Link></p>
        <Link className="auth-back" href="/">Voltar ao início</Link>
      </section>
    </main>
  );
}
