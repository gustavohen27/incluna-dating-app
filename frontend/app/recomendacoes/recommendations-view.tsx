"use client";

/* eslint-disable @next/next/no-img-element -- Images are served directly from Supabase; keep delivery independent of Next.js image optimization. */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { rankRecommendationCandidates } from "@/lib/compatibility";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";
import { DonationNavLink } from "@/app/components/donation-nav-link";

type Profile = { profile_id: number; public_data: Record<string, unknown> };
type Photo = { profile_id: number; photo_path: string; photo_position: number };
type Ranked = ReturnType<typeof rankRecommendationCandidates>;
type Cached = { ranked: Ranked; photos: Record<number, string>; expiresAt: number };
const cache = new Map<number, Cached>();
if (typeof window !== "undefined") window.addEventListener("incluna:interactions-changed", () => cache.clear());

export default function RecommendationsView({ ownProfileId, ownProfileData }: { ownProfileId: number; ownProfileData: Record<string, unknown> }) {
  const [ranked, setRanked] = useState<Ranked>([]);
  const [photos, setPhotos] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const load = useCallback(async (force = false) => {
    const cached = cache.get(ownProfileId);
    if (!force && cached && cached.expiresAt > Date.now()) {
      setRanked(cached.ranked); setPhotos(cached.photos); setLoading(false); return;
    }
    setLoading(true); setError("");
    try {
      const supabase = createClient();
      const profilesResult = await supabase.rpc("list_recommendation_candidates", { p_limit: 100 });
      if (profilesResult.error) throw profilesResult.error;
      const candidates = (profilesResult.data ?? []) as Profile[];
      let candidatesWithDistance = candidates;
      if (candidates.length) {
        const { data: distanceRows, error: distanceError } = await supabase.rpc("get_profile_distances", {
          p_profile_ids: candidates.slice(0, 100).map((profile) => profile.profile_id),
        });
        if (distanceError) throw distanceError;
        const distanceByProfile = new Map(
          ((distanceRows ?? []) as Array<{ profile_id: number; distance_km: number }>).map((row) => [row.profile_id, row.distance_km]),
        );
        candidatesWithDistance = candidates.map((profile) => ({
          ...profile,
          public_data: {
            ...profile.public_data,
            ...(distanceByProfile.has(profile.profile_id) ? { Distance: distanceByProfile.get(profile.profile_id) } : {}),
          },
        }));
      }
      const nextRanked = rankRecommendationCandidates(ownProfileData, candidatesWithDistance);
      const topIds = nextRanked.slice(0, 100).map((item) => item.profile.profile_id);
      let photoMap: Record<number, string> = {};
      if (topIds.length) {
        const { data, error: photoError } = await supabase.rpc("discover_profile_photos_for_profiles", { p_profile_ids: topIds });
        if (photoError) throw photoError;
        for (const photo of [...((data ?? []) as Photo[])].sort((a, b) => a.photo_position - b.photo_position)) {
          if (photoMap[photo.profile_id] === undefined) photoMap[photo.profile_id] = photo.photo_path;
        }
      }
      setRanked(nextRanked); setPhotos(photoMap);
      cache.set(ownProfileId, { ranked: nextRanked, photos: photoMap, expiresAt: Date.now() + 90_000 });
    } catch (cause) {
      console.error("Could not load recommendations", cause);
      setError("Não foi possível carregar as recomendações. Tente atualizar.");
    } finally { setLoading(false); }
  }, [ownProfileId, ownProfileData]);

  useEffect(() => { void load(); }, [load]);

  function handleAction(profileId: number, action: "unmatch" | "cancel-like" | "block" | "report") {
    if (action === "report") { setNotice("Denúncia enviada."); return; }
    if (action === "block") {
      const next = ranked.filter((item) => item.profile.profile_id !== profileId);
      setRanked(next); cache.delete(ownProfileId);
    }
  }

  return (
    <main className="app-shell">
      <aside className={"sidebar " + (sidebarOpen ? "" : "is-collapsed")}>
        <Link className="brand" href="/" aria-label="Incluna início"><span className="brand-mark" aria-hidden="true"><img src="/incluna-logo.svg" alt="" /></span><span>Incluna</span></Link>
        <button className="sidebar-toggle" type="button" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? "Recolher navegação" : "Expandir navegação"} aria-expanded={sidebarOpen}><span aria-hidden="true">{sidebarOpen ? "←" : "→"}</span></button>
        <div className="sidebar-intro"><span className="eyebrow">ENCONTRE SUA SINTONIA</span><h1>Conexões que fazem sentido.</h1><p>Mais afinidade. Menos julgamentos.</p></div>
        <nav className="main-nav" aria-label="Navegação principal">
          <Link className="nav-link" href="/"><span>◈</span> Descobrir</Link>
          <Link className="nav-link active" href="/recomendacoes" aria-current="page"><span>✧</span> Recomendações</Link>
          <Link className="nav-link" href="/matches"><span>♡</span> Matches</Link>
          <Link className="nav-link" href="/curtidas-recebidas"><span>◎</span> Curtidas recebidas</Link>
          <Link className="nav-link" href="/curtidas-enviadas"><span>↗</span> Curtidas enviadas</Link>
          <Link className="nav-link" href="/perfis-passados"><span>↶</span> Perfis passados</Link>
          <Link className="nav-link" href="/pessoas-bloqueadas"><span>⊘</span> Pessoas bloqueadas</Link>
        </nav>
        <div className="filter-panel passed-sidebar-note"><div className="filter-heading"><div><span className="eyebrow">CURADORIA</span><h2>Recomendações</h2></div><span className="filter-icon">✧</span></div><p>Perfis organizados pela semelhança entre respostas públicas, sem prever compatibilidade afetiva.</p></div>
        <div className="sidebar-bottom"><div className="prototype-label"><span /> Ambiente de desenvolvimento</div></div>
      </aside>
      <div className="main-column">
        <header className="topbar"><div className="breadcrumb"><Link href="/" className="breadcrumb-home">Incluna</Link> <span>/</span> Recomendações</div><div className="topbar-right"><DonationNavLink /><Link className="messages-link" href="/chat">Mensagens <span aria-hidden="true">✉</span></Link><Link className="profile-link" href="/perfil">Perfil <span>↗</span></Link><Link className="settings-link" href="/configuracoes" aria-label="Configurações" title="Configurações">⚙</Link></div></header>
        <div className="content-area passed-content">
          <section className="welcome-row"><div><span className="eyebrow">CURADORIA DE PERFIS</span><h2>Perfis com respostas parecidas</h2></div><p>As recomendações priorizam semelhanças entre objetivos, signos e sistemas de personalidade com dados públicos disponíveis.</p></section>
          <div className="passed-toolbar"><span>{ranked.length} {ranked.length === 1 ? "perfil recomendado" : "perfis recomendados"}</span><button className="interaction-refresh-icon" type="button" onClick={() => void load(true)} disabled={loading} aria-label="Atualizar recomendações" title="Atualizar recomendações">⟳</button></div>
          {notice && <p className="passed-notice" role="status">{notice}</p>}
          {error && <p className="passed-error" role="alert">{error}</p>}
          {loading ? <div className="passed-empty"><span className="sparkle">✧</span><strong>Organizando recomendações...</strong></div> : ranked.length ? (
            <div className="passed-grid relationship-list-grid">
              {ranked.map(({ profile, indicators, comparableCategories, comparableIndicators, similarity }) => {
                const name = typeof profile.public_data.Name === "string" ? profile.public_data.Name : "Perfil sem nome público";
                const distanceLabel = typeof profile.public_data.Distance === "number" ? profile.public_data.Distance + " km de você" : null;
                const details = [profile.public_data.Age].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
                const path = photos[profile.profile_id];
                const counts = [
                  { id: "goals", label: "Objetivos", count: indicators.filter((item) => item.id.startsWith("basics.")).length },
                  { id: "signs", label: "Signos", count: indicators.filter((item) => item.id === "lifestyle.zodiac" || item.id === "lifestyle.chinese_zodiac").length },
                  { id: "personality", label: "Personalidade", count: indicators.filter((item) => item.id.startsWith("personality.")).length },
                ].filter((item) => item.count > 0);
                return <article className="passed-card" key={profile.profile_id}>
                  <ProfileActionMenu targetProfileId={profile.profile_id} ownProfileId={ownProfileId} context="discovery" onComplete={(action) => handleAction(profile.profile_id, action)} />
                  <Link className="profile-card-click-overlay" href={"/perfil/" + profile.profile_id} aria-label={"Ver perfil completo de " + name} />
                  <div className="passed-card-photo">{path ? <img src={"/api/discovery-photos?path=" + encodeURIComponent(path)} alt="" loading="lazy" decoding="async" /> : <span className="photo-placeholder-mark">i</span>}{typeof profile.public_data.Distance === "number" && <span className="profile-distance-badge">{profile.public_data.Distance < 1 ? "<1 km" : Math.round(profile.public_data.Distance) + " km"}</span>}<span className="passed-card-label">Recomendado</span></div>
                  <div className="passed-card-body">
                    <div>
                      <div className="passed-card-heading"><h3>{name}</h3><span>{details || "Informações públicas limitadas"}</span></div>
                    </div>
                    <div className="recommendation-indicators">{counts.map((item) => <span key={item.id}>{item.label} <strong>{item.count}</strong></span>)}</div>
                    <span className="recommendation-similarity">{similarity.overallScore === null ? "Semelhança geral indisponível" : "Semelhança geral: " + similarity.overallScore + "%"}</span>
                    <span className="recommendation-coverage">{comparableCategories} de 3 categorias · {comparableIndicators} {comparableIndicators === 1 ? "comparação" : "comparações"}</span>
                  </div>
                </article>;
              })}
            </div>
          ) : <div className="passed-empty"><span className="sparkle">✧</span><strong>Nenhuma recomendação disponível agora.</strong><p>As recomendações aparecerão quando houver perfis públicos com respostas comparáveis.</p><Link href="/">Voltar para Descobrir</Link></div>}
          <p className="recommendation-note">A semelhança descreve respostas parecidas; não indica atração, sucesso afetivo ou probabilidade de Match. Dados ausentes ou privados são ignorados e signos são recreativos.</p>
          <footer className="page-footer"><span>INCLUNA <i>·</i> CONEXÕES COM RESPEITO E LIBERDADE</span><span>Privacidade em primeiro lugar</span></footer>
        </div>
      </div>
    </main>
  );
}
