import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/auth/actions";
import { ProfileFieldEditor } from "./profile-field-editor";
import { deleteProfilePhoto, setPhotoConsent, updatePhotoVisibility, setPrimaryProfilePhoto } from "./actions";
import { ProfilePhotoGallery } from "./profile-photo-gallery";
import { PROFILE_GROUPS } from "@/lib/profile-fields";




export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string; photo_error?: string; photo_consent?: string; photo_deleted?: string; photo_primary?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) redirect("/login");

  const { data: profile, error } = await supabase
    .from("people")
    .select("id, data, visibility")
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

  const photoPaths = (photoRows ?? []).map((photo) => photo.path as string);
  const { data: signedPhotos, error: signedPhotosError } = photoPaths.length
    ? await supabase.storage.from("photos").createSignedUrls(photoPaths, 300)
    : { data: [], error: null };

  if (signedPhotosError) throw new Error("Não foi possível preparar a visualização das fotos.");

  const signedUrlByPath = new Map(
    (signedPhotos ?? []).flatMap((photo) =>
      photo.signedUrl ? [[photo.path, photo.signedUrl] as const] : []
    )
  );
  const photos = (photoRows ?? []).map((photo) => ({
    id: photo.id as number,
    path: photo.path as string,
    isPublic: photo.is_public as boolean,
    position: photo.position as number,
    url: signedUrlByPath.get(photo.path as string) ?? null,
  }));
  const gallerySlots = Array.from({ length: 6 }, (_, index) => photos[index] ?? null);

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
        {params.saved === "1" && <p className="profile-success" role="status">Alteração salva.</p>}
        {params.error === "validation" && <p className="auth-error" role="alert">O valor informado não é válido para esse campo.</p>}
        {params.error === "save" && <p className="auth-error" role="alert">Não foi possível salvar. Nenhuma alteração foi confirmada.</p>}
        {params.photo_error === "visibility" && <p className="auth-error" role="alert">Não foi possível alterar a privacidade da foto. Verifique se o consentimento de fotos está ativo.</p>}
        {params.photo_error === "delete" && <p className="auth-error" role="alert">Não foi possível excluir a foto. Tente novamente.</p>}
        {params.photo_error === "consent" && <p className="auth-error" role="alert">Não foi possível atualizar o consentimento. Nenhuma alteração foi confirmada.</p>}
        {params.photo_consent === "active" && <p className="profile-success" role="status">Consentimento registrado. Suas fotos continuam privadas até você publicá-las individualmente.</p>}
        {params.photo_consent === "revoked" && <p className="profile-success" role="status">Consentimento revogado. Todas as suas fotos foram tornadas privadas.</p>}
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
          {photoConsentActive === true && (
            <div className="profile-photo-consent profile-photo-consent-active">
              <p>Você autorizou o armazenamento e processamento das fotos. Elas continuam privadas até você publicá-las individualmente.</p>
              <form action={setPhotoConsent}>
                <input type="hidden" name="granted" value="false" />
                <button type="submit" className="profile-photo-consent-revoke">Revogar consentimento de fotos</button>
              </form>
            </div>
          )}
          <p className="profile-photo-note">
            As imagens são convertidas para JPEG, redimensionadas e têm metadados removidos antes do envio. O limite de seis fotos e o consentimento também são impostos pelo backend. URLs de visualização expiram em cinco minutos.
          </p>
        </section>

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
        <div className="profile-account-actions">
          <form action={signOut} className="onboarding-signout">
            <button type="submit">Sair da conta</button>
          </form>
          <Link href="/configuracoes" className="profile-settings-link" aria-label="Abrir configurações" title="Configurações">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z" />
              <path d="m19.4 13.5 1.1.9-1.1 1.9-1.4-.5a7.8 7.8 0 0 1-1.5.9l-.2 1.5h-2.2l-.4-1.5a7.8 7.8 0 0 1-1.7 0l-.8 1.3-1.9-1.1.5-1.4a7.8 7.8 0 0 1-.9-1.5l-1.5-.2v-2.2l1.5-.4a7.8 7.8 0 0 1 0-1.7L5.6 8.7l1.1-1.9 1.4.5a7.8 7.8 0 0 1 1.5-.9l.2-1.5H12l.4 1.5a7.8 7.8 0 0 1 1.7 0l.8-1.3 1.9 1.1-.5 1.4a7.8 7.8 0 0 1 .9 1.5l1.5.2v2.2l-1.5.4a7.8 7.8 0 0 1 0 1.6Z" />
            </svg>
          </Link>
        </div>
      </section>
    </main>
  );
}
