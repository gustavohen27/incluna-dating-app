import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { DeleteAccountPanel } from "./delete-account-panel";

export default async function SettingsPage() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();

  if (error || !user) redirect("/login");

  return (
    <main className="auth-page settings-page">
      <section className="auth-card auth-card-wide settings-card">
        <div className="profile-page-top">
          <Link className="auth-brand" href="/">incluna</Link>
          <Link className="profile-back" href="/" aria-label="Voltar à descoberta" title="Voltar à descoberta"><span aria-hidden="true">←</span></Link>
        </div>
        <span className="eyebrow">CONTROLE DA SUA CONTA</span>
        <h1>Configurações</h1>
        <p className="auth-description">Gerencie sua conta e encontre informações importantes sobre seus dados.</p>
        <div className="settings-account-summary">
          <span>Conta conectada</span>
          <strong>{user.email ?? "E-mail não disponível"}</strong>
        </div>
        <DeleteAccountPanel />
        <p className="settings-back-link"><Link href="/perfil">Voltar ao meu perfil</Link></p>
      </section>
    </main>
  );
}
