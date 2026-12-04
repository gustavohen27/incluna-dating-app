import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/auth/actions";
import { ProfileFieldEditor } from "./profile-field-editor";
import { ProfileChangesPanel, ProfileChangesProvider } from "./profile-changes";
import { ProfilePhotoGallery } from "./profile-photo-gallery";
import { PROFILE_GROUPS } from "@/lib/profile-fields";
import { setPhotoConsent } from "./actions";
import { ProfileLocationPicker } from "@/app/components/profile-location-picker";




export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string; photo_error?: string; photo_consent?: string; photo_deleted?: string; photo_primary?: string; location_error?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) redirect("/login");

  const { data: profile, error } = await supabase
    .from("people")
    .select("id, data, visibility, is_discoverable")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) throw new Error("Não foi possível carregar seu perfil com segurança.");
  if (!profile) redirect("/onboarding");

  const profileData = (profile.data ?? {}) as Record<string, unknown>;
  const visibility = (profile.visibility ?? {}) as Record<string, string>;
  const { data: photoRows, error: photosError } = await supabase
    .from("profile_photos")
    .select("id, path, is_public, position")
    .eq("profile_id", profile.id)
    .order("position", { ascending: true });

  if (photosError) throw new Error("Não foi possível carregar suas fotos com segurança.");

  const { data: photoConsentActive, error: photoConsentError } = await supabase.rpc("has_active_photo_consent");
  if (photoConsentError) throw new Error("Não foi possível verificar o consentimento de fotos.");

  const { data: locationRows, error: locationError } = await supabase.rpc("get_my_profile_location");
  if (locationError) throw new Error("Não foi possível carregar sua localização com segurança.");
  const savedLocation = (locationRows ?? [])[0] as { city: string; state: string; country_code: string; source: "gps" | "manual" } | undefined;
  const profileCityParts = typeof profileData.City === "string" ? profileData.City.split(",").map((part) => part.trim()) : [];

  const photos = (photoRows ?? []).map((photo) => ({
    id: photo.id as number,
    path: photo.path as string,
    isPublic: photo.is_public as boolean,
    position: photo.position as number,
    url: `/api/profile-photos/${photo.id}`,
  }));
  const gallerySlots = Array.from({ length: 6 }, (_, index) => photos[index] ?? null);

  return (
    <ProfileChangesProvider profileData={profileData} visibility={visibility} isDiscoverable={profile.is_discoverable === true} photoSettings={photos.map((photo) => ({ id: photo.id, isPublic: photo.isPublic, position: photo.position }))}>
    <main className="auth-page profile-page">
      <section className="auth-card auth-card-wide profile-card">
        <div className="profile-page-top">
          <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /><span>Incluna</span></Link>
          <Link className="profile-back" href="/" aria-label="Voltar à descoberta" title="Voltar à descoberta"><span aria-hidden="true">←</span></Link>
        </div>
        <span className="eyebrow">SEU ESPAÇO, SUAS ESCOLHAS</span>
        <h1>Meu perfil</h1>
        <div className="profile-preview-actions"><Link className="profile-preview-link" href="/perfil/visualizar">Visualizar meu perfil ↗</Link></div>
        <p className="auth-description">
          Organize suas informações por categoria e escolha individualmente o que poderá aparecer
          para outras pessoas. Tudo começa privado.
        </p>
        <ProfileChangesPanel />
        {params.location_error === "save" && <p className="auth-error" role="alert">O perfil foi criado, mas não foi possível salvar a localização. Configure-a novamente abaixo.</p>}
        {params.saved === "1" && <p className="profile-success" role="status">Alteração salva.</p>}
        {params.error === "validation" && <p className="auth-error" role="alert">O valor informado não é válido para esse campo.</p>}
        {params.error === "save" && <p className="auth-error" role="alert">Não foi possível salvar. Nenhuma alteração foi confirmada.</p>}
        {params.photo_error === "visibility" && <p className="auth-error" role="alert">Não foi possível alterar a privacidade da foto. Verifique se o consentimento de fotos está ativo.</p>}
        {params.photo_error === "delete" && <p className="auth-error" role="alert">Não foi possível excluir a foto. Tente novamente.</p>}
        {params.photo_error === "consent" && <p className="auth-error" role="alert">Não foi possível atualizar o consentimento. Nenhuma alteração foi confirmada.</p>}
        {params.photo_consent === "active" && <p className="profile-success" role="status">Consentimento registrado. Suas fotos continuam privadas até você publicá-las individualmente.</p>}
        {params.photo_consent === "revoked" && photoConsentActive !== true && <p className="profile-success" role="status">Consentimento revogado. Todas as suas fotos foram tornadas privadas.</p>}
        {params.photo_deleted === "1" && <p className="profile-success" role="status">Foto excluída.</p>}
        {params.photo_primary === "1" && <p className="profile-success" role="status">Foto principal atualizada.</p>}
        {params.photo_error === "primary" && <p className="auth-error" role="alert">Não foi possível definir essa foto como principal. Atualize a página e tente novamente.</p>}

        <section className="profile-photos-section" aria-labelledby="profile-photos-title">
          <div className="profile-section-heading">
            <div>
              <span className="eyebrow">SUA GALERIA</span>
              <h2 id="profile-photos-title">Fotos do perfil</h2>
            </div>
            <span className="profile-section-count">{photos.length} / 6</span>
          </div>
          <ProfilePhotoGallery photos={photos} consentActive={photoConsentActive === true} />
          <p className="profile-photo-note">
            As imagens são convertidas para JPEG, redimensionadas e têm metadados removidos antes do envio. O limite de seis fotos e o consentimento também são impostos pelo backend. A visualização das fotos verifica sua sessão e suas permissões a cada solicitação, sem gerar URLs compartilháveis.
          </p>
          {photoConsentActive === true && (
            <div className="profile-photo-consent-footer">
              <p>Consentimento ativo · suas fotos permanecem privadas até você publicá-las.</p>
              <form action={setPhotoConsent}>
                <input type="hidden" name="granted" value="false" />
                <button type="submit" className="profile-photo-consent-revoke">Revogar consentimento</button>
              </form>
            </div>
          )}
        </section>

        <ProfileLocationPicker
          mode="profile"
          initialCity={savedLocation?.city ?? profileCityParts[0] ?? ""}
          initialState={savedLocation?.state ?? profileCityParts[1] ?? ""}
          initialCountryCode={savedLocation?.country_code ?? "BR"}
          initialCountryName={savedLocation?.country_code === "BR" ? "Brasil" : savedLocation?.country_code ?? "Brasil"}
          initialSource={savedLocation?.source ?? null}
        />

        <div className="profile-groups">
          {PROFILE_GROUPS.map((group) => (
            <details className="profile-group" key={group.title}>
              <summary className="profile-group-heading">
                <span><span className="eyebrow">CATEGORIA</span><strong>{group.title}</strong></span>
                <span className="profile-chevron" aria-hidden="true">⌄</span>
              </summary>
              {"subgroups" in group ? (
                <div className="profile-subgroups">
                  {group.subgroups.map((subgroup) => (
                    <details className="profile-subgroup" key={subgroup.title}>
                      <summary><span>{subgroup.title}</span><span className="profile-chevron" aria-hidden="true">⌄</span></summary>
                      <div className="profile-fields">
                        {subgroup.fields.map((field) => (
                          <ProfileFieldEditor key={field.id} field={field} />
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              ) : (
                <div className="profile-fields">
                  {group.fields.map((field) => (
                    <ProfileFieldEditor key={field.id} field={field} />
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
        <div className="profile-account-actions">
          <form action={signOut} className="onboarding-signout">
            <button type="submit">Sair da conta</button>
          </form>
          <Link href="/configuracoes" className="profile-settings-link" aria-label="Abrir configurações" title="Configurações">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.527-.94 3.31.842 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.527-.842 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.527.94-3.31-.842-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.527.842-3.31 2.37-2.37.996.613 2.296.07 2.572-1.065z" />
              <path d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
            </svg>
          </Link>
        </div>
      </section>
    </main>
    </ProfileChangesProvider>
  );
}
