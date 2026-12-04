"use client";

/* eslint-disable @next/next/no-img-element -- Images are served directly from Supabase; keep delivery independent of Next.js image optimization. */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";

type PassedProfile = {
  profile_id: number;
  public_data: Record<string, unknown>;
  passed_at: string;
};

type DiscoveryPhoto = {
  profile_id: number;
  photo_path: string;
  photo_position: number;
};

export default function PassedProfilesView() {
  const [profiles, setProfiles] = useState<PassedProfile[]>([]);
  const [ownProfileId, setOwnProfileId] = useState<number | null>(null);
  const [photos, setPhotos] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarScrolling, setSidebarScrolling] = useState(false);
  const [carouselPage, setCarouselPage] = useState(0);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadProfiles = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Sessão não encontrada.");
      const { data: ownProfile, error: ownProfileError } = await supabase.from("people").select("id").eq("user_id", user.id).maybeSingle();
      if (ownProfileError || !ownProfile) throw new Error("Perfil não encontrado.");
      setOwnProfileId(Number(ownProfile.id));
      const { data, error: passError } = await supabase.rpc("list_passed_profiles");
      if (passError) throw passError;
      const items = (data ?? []) as PassedProfile[];
      const [{ data: photoData, error: photoError }, { data: distanceRows, error: distanceError }] = items.length === 0
        ? [{ data: [], error: null }, { data: [], error: null }]
        : await Promise.all([
            supabase.rpc("discover_profile_photos"),
            supabase.rpc("get_profile_distances", { p_profile_ids: items.map((item) => item.profile_id) }),
          ]);
      if (photoError) throw photoError;
      if (distanceError) throw distanceError;
      const distanceByProfile = new Map(((distanceRows ?? []) as Array<{ profile_id: number; distance_km: number }>).map((row) => [row.profile_id, row.distance_km]));
      const profilesWithDistance = items.map((item) => ({
        ...item,
        public_data: {
          ...item.public_data,
          ...(distanceByProfile.has(item.profile_id) ? { Distance: distanceByProfile.get(item.profile_id) } : {}),
        },
      }));
      const photoMap: Record<number, string> = {};
      for (const photo of [...((photoData ?? []) as DiscoveryPhoto[])].sort((a, b) => a.photo_position - b.photo_position)) {
        if (items.some((profile) => profile.profile_id === photo.profile_id) && photoMap[photo.profile_id] === undefined) {
          photoMap[photo.profile_id] = photo.photo_path;
        }
      }
      setProfiles(profilesWithDistance);
      setPhotos(photoMap);
    } catch (cause) {
      console.error("Could not load passed profiles", cause);
      setError("Não foi possível carregar seus perfis passados. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  useEffect(() => () => {
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
  }, []);

  useEffect(() => {
    setCarouselPage((current) => Math.min(current, Math.max(0, Math.ceil(profiles.length / 3) - 1)));
  }, [profiles.length]);

  function handleSidebarScroll() {
    setSidebarScrolling(true);
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => setSidebarScrolling(false), 700);
  }

  async function likeProfile(profile: PassedProfile) {
    if (actingId !== null) return;
    setActingId(profile.profile_id);
    setNotice("");
    setError("");
    try {
      const supabase = createClient();
      const { error: likeError } = await supabase.rpc("like_passed_profile", {
        p_target_profile_id: profile.profile_id,
      });
      if (likeError) throw likeError;

      const { data: { user } } = await supabase.auth.getUser();
      let matched = false;
      if (user) {
        const { data: ownProfile } = await supabase.from("people").select("id").eq("user_id", user.id).maybeSingle();
        if (ownProfile?.id) {
          const { data: reciprocal } = await supabase
            .from("likes")
            .select("from_id")
            .eq("from_id", profile.profile_id)
            .eq("to_id", ownProfile.id)
            .maybeSingle();
          matched = Boolean(reciprocal);
        }
      }
      setProfiles((current) => current.filter((item) => item.profile_id !== profile.profile_id));
      setNotice(matched ? "É um Match! Vocês curtiram um ao outro." : "Curtida enviada. O perfil saiu da lista de passados.");
    } catch (cause) {
      console.error("Could not like passed profile", cause);
      setError("Não foi possível enviar a curtida. O perfil continua na sua lista.");
    } finally {
      setActingId(null);
    }
  }

  async function restoreProfile(profile: PassedProfile) {
    if (actingId !== null) return;
    setActingId(profile.profile_id);
    setNotice("");
    setError("");
    try {
      const supabase = createClient();
      const { error: restoreError } = await supabase.rpc("restore_passed_profile", {
        p_target_profile_id: profile.profile_id,
      });
      if (restoreError) throw restoreError;
      setProfiles((current) => current.filter((item) => item.profile_id !== profile.profile_id));
      setNotice("Perfil restaurado. Ele poderá aparecer novamente quando você atualizar a descoberta.");
    } catch (cause) {
      console.error("Could not restore passed profile", cause);
      setError("Não foi possível restaurar o perfil. Tente novamente.");
    } finally {
      setActingId(null);
    }
  }

  return (
    <main className="app-shell">
      <aside className={"sidebar " + (sidebarOpen ? "" : "is-collapsed") + (sidebarScrolling ? " is-scrolling" : "")} onScroll={handleSidebarScroll}>
        <Link className="brand" href="/" aria-label="Incluna início">
          <span className="brand-mark" aria-hidden="true"><img src="/incluna-logo.svg" alt="" /></span>
          <span>incluna</span>
        </Link>
        <button className="sidebar-toggle" type="button" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? "Recolher navegação" : "Expandir navegação"} aria-expanded={sidebarOpen} title={sidebarOpen ? "Recolher navegação" : "Expandir navegação"}><span aria-hidden="true">{sidebarOpen ? "←" : "→"}</span></button>
        <div className="sidebar-intro">
          <span className="eyebrow">ENCONTRE SUA SINTONIA</span>
          <h1>Conexões que fazem sentido.</h1>
          <p>Mais afinidade. Menos julgamentos.</p>
        </div>
        <nav className="main-nav" aria-label="Navegação principal">
          <Link className="nav-link" href="/"><span>◈</span> Descobrir</Link>
          <Link className="nav-link" href="/recomendacoes"><span>✧</span> Recomendações</Link>
          <Link className="nav-link" href="/matches"><span>♡</span> Matches</Link>
          <Link className="nav-link" href="/curtidas-recebidas"><span>◎</span> Curtidas recebidas</Link>
          <Link className="nav-link" href="/curtidas-enviadas"><span>↗</span> Curtidas enviadas</Link>
          <Link className="nav-link active" href="/perfis-passados" aria-current="page"><span>↶</span> Perfis passados</Link>
          <Link className="nav-link" href="/pessoas-bloqueadas"><span>⊘</span> Pessoas bloqueadas</Link>
        </nav>
        <div className="filter-panel passed-sidebar-note">
          <div className="filter-heading">
            <div><span className="eyebrow">SUAS ESCOLHAS</span><h2>Perfis passados</h2></div>
            <span className="filter-icon">↶</span>
          </div>
          <p>Perfis que você decidiu retirar da descoberta. Você pode reconsiderar ou demonstrar interesse.</p>
        </div>
        <div className="sidebar-bottom">
          <div className="prototype-label"><span /> Ambiente de desenvolvimento</div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="breadcrumb"><Link href="/" className="breadcrumb-home">Incluna</Link> <span>/</span> Perfis passados</div>
          <div className="topbar-right">
            <button className="messages-link" type="button" disabled aria-label="Mensagens — em breve" title="Chat global — em breve">Messages <span aria-hidden="true">✉</span></button>
            <Link className="profile-link" href="/perfil">Perfil <span>↗</span></Link>
            <Link className="settings-link" href="/configuracoes" aria-label="Configurações" title="Configurações">⚙</Link>
          </div>
        </header>

        <div className="content-area passed-content">
          <section className="welcome-row">
            <div>
              <span className="eyebrow">HISTÓRICO DE DESCOBERTA</span>
              <h2>Perfis passados</h2>
            </div>
            <p>Suas decisões continuam sob seu controle. Você pode curtir alguém ou restaurar o perfil à descoberta.</p>
          </section>

          <div className="passed-toolbar">
            <span>{profiles.length} {profiles.length === 1 ? "perfil" : "perfis"} na sua lista</span>
            <button className="interaction-refresh-icon" type="button" onClick={() => void loadProfiles()} disabled={loading || actingId !== null} aria-label="Atualizar perfis passados" title="Atualizar perfis passados"><span aria-hidden="true">⟳</span></button>
          </div>

          {notice && <p className="passed-notice" role="status" aria-live="polite">{notice}</p>}
          {error && <p className="passed-error" role="alert">{error}</p>}

          {loading ? (
            <div className="passed-empty"><span className="sparkle">✧</span><strong>Carregando seus perfis passados...</strong></div>
          ) : profiles.length > 0 ? (
            <div className="passed-carousel">
              <button className="interaction-carousel-arrow" type="button" aria-label="Perfis anteriores" onClick={() => setCarouselPage((current) => Math.max(0, current - 1))} disabled={carouselPage === 0}>‹</button>
              <div className="passed-grid">
              {profiles.slice(carouselPage * 3, carouselPage * 3 + 3).map((profile) => {
                const name = typeof profile.public_data.Name === "string" ? profile.public_data.Name : "Perfil sem nome público";
                const details = [profile.public_data.Age, profile.public_data.City].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
                const photoPath = photos[profile.profile_id];
                const photoUrl = photoPath ? "/api/discovery-photos?path=" + encodeURIComponent(photoPath) : null;
                const busy = actingId === profile.profile_id;
                return (
                  <article className="passed-card" key={profile.profile_id}>
                    <ProfileActionMenu targetProfileId={profile.profile_id} ownProfileId={ownProfileId} context="passed" disabled={actingId !== null} onComplete={(action) => { if (action === "block") setProfiles((current) => current.filter((item) => item.profile_id !== profile.profile_id)); }} />
                    <Link className="profile-card-click-overlay" href={"/perfil/" + profile.profile_id} aria-label={"Visualizar perfil de " + name} />
                    <div className="passed-card-photo">
                      {photoUrl ? <img src={photoUrl} alt={"Foto de " + name} /> : <span className="photo-placeholder-mark">i</span>}
                      {typeof profile.public_data.Distance === "number" && <span className="profile-distance-badge">{profile.public_data.Distance < 1 ? "<1 km" : Math.round(profile.public_data.Distance) + " km"}</span>}
                      <span className="passed-card-label">Perfil passado</span>
                    </div>
                    <div className="passed-card-body">
                      <div className="passed-card-heading">
                        <h3>{name}</h3>
                        {details && <span>{details}</span>}
                      </div>
                      <div className="passed-card-actions">
                        <button className="passed-like-button" type="button" onClick={() => void likeProfile(profile)} disabled={actingId !== null}>
                          {busy ? "Aguarde..." : "♡ Curtir"}
                        </button>
                        <button className="passed-restore-button" type="button" onClick={() => void restoreProfile(profile)} disabled={actingId !== null}>
                          Restaurar
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
              </div>
              <button className="interaction-carousel-arrow" type="button" aria-label="Próximos perfis" onClick={() => setCarouselPage((current) => Math.min(Math.ceil(profiles.length / 3) - 1, current + 1))} disabled={carouselPage >= Math.ceil(profiles.length / 3) - 1}>›</button>
              {Math.ceil(profiles.length / 3) > 1 && <span className="interaction-carousel-page">{carouselPage + 1} / {Math.ceil(profiles.length / 3)}</span>}
            </div>
          ) : (
            <div className="passed-empty">
              <span className="sparkle">↶</span>
              <strong>{error ? "Não foi possível exibir a lista." : "Sua lista está vazia."}</strong>
              <p>Quando você passar um perfil na descoberta, ele aparecerá aqui para que possa reconsiderar depois.</p>
              <Link href="/">Voltar para Descobrir</Link>
            </div>
          )}

          <footer className="page-footer">
            <span>INCLUNA <i>·</i> CONEXÕES COM RESPEITO E LIBERDADE</span>
            <span>Privacidade em primeiro lugar</span>
          </footer>
        </div>
      </div>
    </main>
  );
}
