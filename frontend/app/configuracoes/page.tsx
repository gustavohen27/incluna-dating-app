import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DeleteAccountPanel } from "./delete-account-panel";
import { BlockedProfilesSettings } from "./blocked-profiles-settings";
import { signOut, changeAccountEmail } from "@/app/auth/actions";

const emailErrors: Record<string, string> = {
  validation: "Informe o novo e-mail e sua senha atual.",
  same: "O novo endereço precisa ser diferente do atual.",
  credentials: "A senha atual está incorreta.",
  generic: "Não foi possível solicitar a alteração. Confira o endereço e tente novamente.",
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ email_error?: string; email_pending?: string; email_changed?: string; email_step?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect("/login");

  return (
    <main className="auth-page settings-page">
      <section className="auth-card auth-card-wide settings-card">
        <div className="profile-page-top">
          <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /><span>Incluna</span></Link>
          <Link className="profile-back" href="/" aria-label="Voltar à descoberta" title="Voltar à descoberta"><span aria-hidden="true">←</span></Link>
        </div>
        <span className="eyebrow">CONTROLE DA SUA CONTA</span>
        <h1>Configurações</h1>
        <p className="auth-description">Gerencie sua conta e encontre informações importantes sobre seus dados.</p>
        <div className="settings-account-summary">
          <span>Conta conectada</span>
          <strong>{user.email ?? "E-mail não disponível"}</strong>
        </div>
        <section className="settings-security-section" aria-labelledby="email-change-title">
          <h2 id="email-change-title">Alterar e-mail</h2>
          <p className="auth-description">Para proteger sua conta, confirme sua senha atual. A mudança só será concluída após as confirmações enviadas pelo Supabase aos endereços de e-mail envolvidos.</p>
          {params.email_error && <p className="auth-error" role="alert">{emailErrors[params.email_error] ?? emailErrors.generic}</p>}
          {params.email_pending === "1" && <p className="profile-success" role="status">Solicitação enviada. Confira as mensagens nos endereços antigo e novo para confirmar a alteração.</p>}
          {params.email_step === "1" && <p className="profile-success" role="status">Primeira confirmação recebida. Agora confirme pelo link enviado ao outro endereço de e-mail para concluir a alteração.</p>}
          {params.email_changed === "1" && <p className="profile-success" role="status">Confirmação processada. Se a alteração ainda não estiver concluída, confira o outro endereço de e-mail.</p>}
          <form action={changeAccountEmail} className="auth-form">
            <label htmlFor="new_email">Novo e-mail</label>
            <input id="new_email" name="new_email" type="email" autoComplete="email" maxLength={320} required />
            <label htmlFor="current_password">Senha atual</label>
            <input id="current_password" name="current_password" type="password" autoComplete="current-password" required />
            <button type="submit">Solicitar alteração</button>
          </form>
        </section>
        <BlockedProfilesSettings cacheKey={user.id} />
        <DeleteAccountPanel />
        <div className="settings-footer-links">
          <Link href="/perfil">Voltar ao meu perfil</Link>
          <form action={signOut}><button type="submit">Sair da conta</button></form>
        </div>
      </section>
    </main>
  );
}
