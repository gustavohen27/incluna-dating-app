import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/auth/actions";
import { updateBasicFieldVisibility } from "./actions";

const BASIC_FIELDS = [
  { id: "basics.display_name", key: "Name", label: "Nome" },
  { id: "basics.age", key: "Age", label: "Idade" },
  { id: "basics.city", key: "City", label: "Cidade" },
  { id: "basics.looking_for", key: "Looking for", label: "O que procura" },
  { id: "basics.relationship_status", key: "Relationship status", label: "Estado de relacionamento" },
] as const;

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
          <Link className="profile-back" href="/">Voltar à descoberta</Link>
        </div>
        <span className="eyebrow">SEU ESPAÇO, SUAS ESCOLHAS</span>
        <h1>Meu perfil</h1>
        <p className="auth-description">
          Confira suas informações e escolha individualmente o que poderá aparecer
          para outras pessoas. Tudo começa privado.
        </p>

        {params.saved === "1" && <p className="profile-success" role="status">Privacidade atualizada.</p>}
        {params.error === "validation" && <p className="auth-error" role="alert">Não foi possível reconhecer essa alteração.</p>}
        {params.error === "save" && <p className="auth-error" role="alert">Não foi possível salvar. Nenhuma alteração foi confirmada.</p>}

        <div className="profile-fields">
          {BASIC_FIELDS.map((field) => {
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
          })}
        </div>

        <p className="profile-privacy-note">
          Tornar uma informação pública é uma escolha individual. Ela só poderá ser
          exibida nas áreas de descoberta autorizadas pelo Incluna.
        </p>
        <form action={signOut} className="onboarding-signout">
          <button type="submit">Sair da conta</button>
        </form>
      </section>
    </main>
  );
}
