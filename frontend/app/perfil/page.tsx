import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/auth/actions";
import { ProfileFieldEditor } from "./profile-field-editor";
import { updatePhotoVisibility } from "./actions";
import { PROFILE_GROUPS } from "@/lib/profile-fields";




export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string; photo_error?: string }>;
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
  const { data: photoRows, error: photosError } = await supabase
    .from("profile_photos")
    .select("id, path, is_public, position")
    .eq("profile_id", profile.id)
    .order("position", { ascending: true });

  if (photosError) throw new Error("Não foi possível carregar suas fotos com segurança.");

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

        <section className="profile-photos-section" aria-labelledby="profile-photos-title">
          <div className="profile-section-heading">
            <div>
              <span className="eyebrow">SUA GALERIA</span>
              <h2 id="profile-photos-title">Fotos do perfil</h2>
            </div>
            <span className="profile-section-count">{photos.length} / 6</span>
          </div>
          <div className="profile-photo-grid" aria-label="Grade para até seis fotos">
            {gallerySlots.map((photo, index) => (
              <div
                className={`profile-photo-slot ${index === 0 ? "primary-photo-slot" : "secondary-photo-slot"} ${photo?.url ? "has-photo" : ""}`}
                key={photo?.id ?? `empty-${index}`}
                style={photo?.url ? { backgroundImage: `linear-gradient(180deg, rgba(12,10,16,.08), rgba(12,10,16,.58)), url("${photo.url}")` } : undefined}
                role={photo?.url ? "img" : undefined}
                aria-label={photo ? `Foto ${index + 1} do perfil` : `Espaço para foto ${index + 1}`}
              >
                {index === 0 && <span className="primary-photo-label">FOTO PRINCIPAL</span>}
                {!photo && <span className="photo-slot-plus">＋</span>}
                {photo && (
                  <div className="profile-photo-controls">
                    <small>{photo.url ? (photo.isPublic ? "Pública" : "Privada") : "Foto indisponível"}</small>
                    <form action={updatePhotoVisibility}>
                      <input type="hidden" name="photo_id" value={photo.id} />
                      <input type="hidden" name="is_public" value={String(!photo.isPublic)} />
                      <button type="submit" disabled={!photo.url}>
                        {photo.isPublic ? "Tornar privada" : "Tornar pública"}
                      </button>
                    </form>
                  </div>
                )}
                {!photo && <small>{index === 0 ? "Foto principal" : "Adicionar foto"}</small>}
              </div>
            ))}
          </div>
          <p className="profile-photo-note">
            Suas fotos são carregadas do armazenamento privado. A publicação individual depende do consentimento ativo;
            URLs temporárias expiram em cinco minutos. O envio de novas fotos será integrado na próxima etapa.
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
        <form action={signOut} className="onboarding-signout">
          <button type="submit">Sair da conta</button>
        </form>
      </section>
    </main>
  );
}
