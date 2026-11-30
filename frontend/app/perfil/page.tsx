import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/auth/actions";
import { ProfileFieldEditor } from "./profile-field-editor";
import { PROFILE_GROUPS } from "@/lib/profile-fields";




export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) redirect("/login");

  const { data: profile, error } = await supabase
    .from("people")
    .select("data, visibility")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) throw new Error("Não foi possível carregar seu perfil com segurança.");
  if (!profile) redirect("/onboarding");

  const profileData = (profile.data ?? {}) as Record<string, unknown>;
  const visibility = (profile.visibility ?? {}) as Record<string, string>;

  return (
    <main className="auth-page profile-page">
      <section className="auth-card auth-card-wide profile-card">
        <div className="profile-page-top">
          <Link className="auth-brand" href="/">incluna</Link>
          <Link className="profile-back" href="/" aria-label="Voltar à descoberta" title="Voltar à descoberta"><span aria-hidden="true">←</span></Link>
        </div>
        <span className="eyebrow">SEU ESPAÇO, SUAS ESCOLHAS</span>
        <h1>Meu perfil</h1>
        <p className="auth-description">
          Organize suas informações por categoria e escolha individualmente o que poderá aparecer
          para outras pessoas. Tudo começa privado.
        </p>
        <p className="profile-editing-pending" role="note">A edição visual está preparada. O salvamento será ativado após a revisão e aprovação da atualização segura do banco.</p>

        {params.saved === "1" && <p className="profile-success" role="status">Alteração salva.</p>}
        {params.error === "validation" && <p className="auth-error" role="alert">O valor informado não é válido para esse campo.</p>}
        {params.error === "save" && <p className="auth-error" role="alert">Não foi possível salvar. Nenhuma alteração foi confirmada.</p>}

        <section className="profile-photos-section" aria-labelledby="profile-photos-title">
          <div className="profile-section-heading">
            <div>
              <span className="eyebrow">SUA GALERIA</span>
              <h2 id="profile-photos-title">Fotos do perfil</h2>
            </div>
            <span className="profile-section-count">0 / 6</span>
          </div>
          <div className="profile-photo-grid" aria-label="Grade para até seis fotos">
            <div className="profile-photo-slot primary-photo-slot">
              <span className="primary-photo-label">FOTO PRINCIPAL</span>
              <span className="photo-slot-plus">＋</span>
              <small>Foto principal</small>
            </div>
            {Array.from({ length: 5 }, (_, index) => (
              <div className="profile-photo-slot secondary-photo-slot" key={index} aria-label={`Espaço para foto ${index + 2}`}>
                <span className="photo-slot-plus">＋</span>
              </div>
            ))}
          </div>
          <p className="profile-photo-note">A galeria aceitará até seis fotos. O envio e a publicação serão integrados respeitando seus consentimentos e as configurações de privacidade.</p>
        </section>

        <div className="profile-groups">
          {PROFILE_GROUPS.map((group) => (
            <details className="profile-group" key={group.title}>
              <summary className="profile-group-heading">
                <span><span className="eyebrow">CATEGORIA</span><strong>{group.title}</strong></span>
                <span className="profile-disclosure-icon" aria-hidden="true">＋</span>
              </summary>
              {"subgroups" in group ? (
                <div className="profile-subgroups">
                  {group.subgroups.map((subgroup) => (
                    <details className="profile-subgroup" key={subgroup.title}>
                      <summary><span>{subgroup.title}</span><span className="profile-disclosure-icon" aria-hidden="true">＋</span></summary>
                      <div className="profile-fields">
                        {subgroup.fields.map((field) => (
                          <ProfileFieldEditor key={field.id} field={field} profileData={profileData} visibility={visibility} />
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              ) : (
                <div className="profile-fields">
                  {group.fields.map((field) => (
                    <ProfileFieldEditor key={field.id} field={field} profileData={profileData} visibility={visibility} />
                  ))}
                </div>
              )}
            </details>
          ))}
        </div>

        <p className="profile-privacy-note">
          Gender, Interested in e Religion continuarão em uma etapa separada, pois exigem consentimentos individuais.
          Tornar um campo público não garante sua inclusão na descoberta: o backend também precisa autorizá-lo.
        </p>
        <form action={signOut} className="onboarding-signout">
          <button type="submit">Sair da conta</button>
        </form>
      </section>
    </main>
  );
}
