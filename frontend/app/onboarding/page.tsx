import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/auth/actions";
import { saveOnboardingProfile } from "./actions";

const CITIES = [
  "Brasília", "Washington", "Moscow", "Beijing", "Tokyo",
  "Sydney", "Paris", "Berlin", "Ciudad De Mexico", "Toronto",
];

const LOOKING_FOR = [
  ["life partner", "Companheiro(a) para a vida"],
  ["marriage", "Casamento"],
  ["dating", "Namoro"],
  ["friendship", "Amizade"],
  ["mutual connection", "Conexão mútua"],
];

const RELATIONSHIP_STATUS = [
  ["single", "Solteiro(a)"],
  ["widowed", "Viúvo(a)"],
  ["married", "Casado(a)"],
  ["dating someone", "Em um relacionamento"],
  ["divorced", "Divorciado(a)"],
];

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) redirect("/login");

  const { data: profile, error: profileError } = await supabase
    .from("people")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profileError) {
    throw new Error("Não foi possível verificar seu perfil com segurança.");
  }
  if (profile) redirect("/");

  return (
    <main className="auth-page onboarding-page">
      <section className="auth-card auth-card-wide onboarding-card">
        <a className="auth-brand" href="/">incluna</a>
        <span className="eyebrow">SEU ESPAÇO COMEÇA AQUI</span>
        <h1>Vamos criar seu perfil</h1>
        <p className="auth-description">
          Precisamos de algumas informações básicas para preparar sua experiência.
          Você poderá complementar seu perfil depois.
        </p>

        {params.error === "validation" && (
          <p className="auth-error" role="alert">
            Confira os campos. A idade deve ser entre 18 e 100 anos e todas as opções são obrigatórias.
          </p>
        )}
        {params.error === "generic" && (
          <p className="auth-error" role="alert">
            Não foi possível salvar seu perfil. Tente novamente.
          </p>
        )}

        <form action={saveOnboardingProfile} className="auth-form onboarding-form">
          <label htmlFor="name">Como gostaria de ser chamado(a)?</label>
          <input id="name" name="name" type="text" minLength={2} maxLength={80} autoComplete="name" required />

          <label htmlFor="age">Sua idade</label>
          <input id="age" name="age" type="number" min={18} max={100} defaultValue={18} required />

          <label htmlFor="city">Cidade</label>
          <select id="city" name="city" defaultValue="" required>
            <option value="" disabled>Selecione sua cidade</option>
            {CITIES.map((city) => <option value={city} key={city}>{city}</option>)}
          </select>

          <label htmlFor="looking_for">O que está procurando?</label>
          <select id="looking_for" name="looking_for" defaultValue="" required>
            <option value="" disabled>Selecione uma opção</option>
            {LOOKING_FOR.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>

          <label htmlFor="relationship_status">Seu estado de relacionamento</label>
          <select id="relationship_status" name="relationship_status" defaultValue="" required>
            <option value="" disabled>Selecione uma opção</option>
            {RELATIONSHIP_STATUS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>

          <p className="onboarding-privacy">
            Seu perfil começa com as informações privadas. Nada será publicado automaticamente.
          </p>
          <button type="submit">Salvar e continuar</button>
        </form>
        <form action={signOut} className="onboarding-signout">
          <button type="submit">Sair da conta</button>
        </form>
      </section>
    </main>
  );
}
