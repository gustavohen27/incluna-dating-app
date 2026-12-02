import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { updateRecoveredPassword } from "@/app/auth/actions";
import { PASSWORD_HELP_TEXT } from "@/lib/auth/password-policy";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  const amr = claimsData?.claims?.amr;
  const isRecoverySession = Array.isArray(amr) && amr.some(
    (entry) => typeof entry === "object" && entry !== null && "method" in entry && entry.method === "recovery",
  );
  if (userError || claimsError || !user || !isRecoverySession) redirect("/login?error=credentials");
  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-brand" href="/">◉ incluna</Link>
        <span className="eyebrow">NOVA SENHA</span>
        <h1>Crie uma nova senha.</h1>
        <p className="auth-description">Escolha uma senha segura que cumpra todos os requisitos: {PASSWORD_HELP_TEXT}</p>
        {error === "validation" && <p className="auth-error" role="alert">As senhas precisam cumprir todos os requisitos informados e ser iguais.</p>}
        {error === "same_password" && <p className="auth-error" role="alert">A nova senha precisa ser diferente da senha que você já utiliza. Escolha outra senha e tente novamente.</p>}
        {error === "generic" && <p className="auth-error" role="alert">Não foi possível atualizar a senha. Se o problema continuar, solicite um novo link.</p>}
        <form action={updateRecoveredPassword} className="auth-form">
          <label htmlFor="password">Nova senha</label>
          <input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required />
          <small>{PASSWORD_HELP_TEXT}</small>\n          <label htmlFor="password_confirmation">Confirme a nova senha</label>
          <input id="password_confirmation" name="password_confirmation" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required />
          <button type="submit">Salvar nova senha</button>
        </form>
      </section>
    </main>
  );
}
