import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/auth/actions";
import { updateBasicFieldVisibility } from "./actions";

const PROFILE_GROUPS = [
  {
    title: "Basic",
    fields: [
      { id: "basics.display_name", key: "Name", label: "Nome" },
      { id: "basics.age", key: "Age", label: "Idade" },
      { id: "basics.city", key: "City", label: "Cidade" },
      { id: "basics.looking_for", key: "Looking for", label: "O que procura" },
      { id: "basics.relationship_status", key: "Relationship status", label: "Estado de relacionamento" },
      { id: "basics.relationship_type", key: "Relationship type", label: "Tipo de relacionamento" },
    ],
  },
  {
    title: "Personality",
    subgroups: [
      {
        title: "MBTI",
        fields: [{ id: "personality.mbti", key: "MBTI", label: "MBTI" }],
      },
      {
        title: "Big Five",
        fields: [
          { id: "personality.big_five_sloan", key: "Big 5 (SLOAN)", label: "Big 5 (SLOAN)" },
          { id: "personality.big_five_extraversion", key: "Big 5 Extraversion", label: "Extroversão" },
          { id: "personality.big_five_neuroticism", key: "Big 5 Neuroticism", label: "Neuroticismo" },
          { id: "personality.big_five_conscientiousness", key: "Big 5 Conscientiousness", label: "Conscienciosidade" },
          { id: "personality.big_five_agreeableness", key: "Big 5 Agreeableness", label: "Amabilidade" },
          { id: "personality.big_five_openness", key: "Big 5 Openness", label: "Abertura" },
        ],
      },
      {
        title: "Outros sistemas",
        fields: [
          { id: "personality.enneagram", key: "Enneagram", label: "Enneagram" },
          { id: "personality.socionics", key: "Socionics", label: "Socionics" },
          { id: "personality.alignment", key: "Alignment", label: "Alignment" },
          { id: "personality.instinctual_variant", key: "Instinctual Variant", label: "Instinctual Variant" },
          { id: "personality.tritype", key: "Tritype", label: "Tritype" },
          { id: "personality.temperaments", key: "Temperaments", label: "Temperamentos" },
          { id: "personality.classic_jungian", key: "Classic Jungian", label: "Classic Jungian" },
        ],
      },
    ],
  },
  {
    title: "Appearance",
    fields: [
      { id: "appearance.hair_color", key: "Hair color", label: "Cor do cabelo" },
      { id: "appearance.hair_type", key: "Hair type", label: "Tipo de cabelo" },
      { id: "appearance.body_type", key: "Body type", label: "Tipo corporal" },
      { id: "appearance.body_shape", key: "Body shape", label: "Formato corporal" },
      { id: "appearance.nose_type", key: "Nose type", label: "Formato do nariz" },
      { id: "appearance.eye_shape", key: "Eye shape", label: "Formato dos olhos" },
      { id: "appearance.eye_color", key: "Eye color", label: "Cor dos olhos" },
      { id: "appearance.face_shape", key: "Face shape", label: "Formato do rosto" },
    ],
  },
  {
    title: "Lifestyle",
    fields: [
      { id: "lifestyle.gym", key: "Gym", label: "Academia" },
      { id: "lifestyle.children", key: "Children", label: "Filhos" },
      { id: "lifestyle.education_level", key: "Education level", label: "Escolaridade" },
      { id: "lifestyle.drink", key: "Drink", label: "Bebidas" },
      { id: "lifestyle.smoke", key: "Smoke", label: "Tabagismo" },
      { id: "lifestyle.zodiac", key: "Zodiac", label: "Signo" },
    ],
  },
] as const;

function ProfileField({
  field,
  profileData,
  visibility,
}: {
  field: { id: string; key: string; label: string };
  profileData: Record<string, unknown>;
  visibility: Record<string, string>;
}) {
  const value = profileData[field.key];
  const currentVisibility = visibility[field.id] === "public" ? "public" : "private";
  return (
    <article className="profile-field" key={field.id}>
      <div className="profile-field-copy">
        <span>{field.label}</span>
        <strong>{value === null || value === undefined || value === "" ? "Não informado" : String(value)}</strong>
        <small>{currentVisibility === "public" ? "Visível no perfil público" : "Somente você pode ver"}</small>
      </div>
      <form action={updateBasicFieldVisibility}>
        <input type="hidden" name="field_id" value={field.id} />
        <input type="hidden" name="visibility" value={currentVisibility === "public" ? "private" : "public"} />
        <button className="visibility-button" type="submit">
          {currentVisibility === "public" ? "Tornar privado" : "Tornar público"}
        </button>
      </form>
    </article>
  );
}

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

        {params.saved === "1" && <p className="profile-success" role="status">Privacidade atualizada.</p>}
        {params.error === "validation" && <p className="auth-error" role="alert">Não foi possível reconhecer essa alteração.</p>}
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
                          <ProfileField key={field.id} field={field} profileData={profileData} visibility={visibility} />
                        ))}
                      </div>
                    </details>
                  ))}
                </div>
              ) : (
                <div className="profile-fields">
                  {group.fields.map((field) => (
                    <ProfileField key={field.id} field={field} profileData={profileData} visibility={visibility} />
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
