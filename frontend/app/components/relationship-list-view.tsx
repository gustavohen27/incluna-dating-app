"use client";

/* eslint-disable @next/next/no-img-element -- Images are served directly from Supabase; keep delivery independent of Next.js image optimization. */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";
import { DonationNavLink } from "@/app/components/donation-nav-link";

type Kind = "matches" | "incoming" | "sent" | "blocked";
type Profile = { profile_id: number; public_data: Record<string, unknown>; blocked_at?: string };
type Photo = { profile_id: number; photo_path: string; photo_position: number };
type CacheEntry = { profiles: Profile[]; photos: Record<number, string>; expiresAt: number };
const cache = new Map<string, CacheEntry>();
if (typeof window !== "undefined") window.addEventListener("incluna:interactions-changed", () => cache.clear());
const titles: Record<Kind, { title: string; eyebrow: string; description: string; empty: string; rpc: "list_my_matches" | "list_incoming_likes" | "list_my_sent_likes" | "list_my_blocked_profiles" }> = {
  matches: { title: "Matches", eyebrow: "CONEXÕES MÚTUAS", description: "Pessoas com quem você demonstrou interesse e recebeu interesse de volta.", empty: "Seus Matches aparecerão aqui quando houver curtidas mútuas.", rpc: "list_my_matches" },
  incoming: { title: "Curtidas recebidas", eyebrow: "PESSOAS INTERESSADAS", description: "Pessoas que curtiram seu perfil e aguardam sua decisão.", empty: "Quando alguém curtir você, o perfil aparecerá aqui.", rpc: "list_incoming_likes" },
  sent: { title: "Curtidas enviadas", eyebrow: "SEU INTERESSE", description: "Pessoas que você curtiu e que ainda não deram Match.", empty: "As curtidas que você enviar aparecerão aqui.", rpc: "list_my_sent_likes" },
  blocked: { title: "Pessoas bloqueadas", eyebrow: "SEU CONTROLE", description: "Perfis que você bloqueou. Você pode desbloqueá-los para restaurar a relação anterior, quando ela ainda existir.", empty: "Você ainda não bloqueou ninguém.", rpc: "list_my_blocked_profiles" },
};
const nav = [
  ["◈", "Descobrir", "/"],
  ["✧", "Recomendações", "/recomendacoes"],
  ["♡", "Matches", "/matches"],
  ["◎", "Curtidas recebidas", "/curtidas-recebidas"],
  ["↗", "Curtidas enviadas", "/curtidas-enviadas"],
  ["↶", "Perfis passados", "/perfis-passados"],
  ["⊘", "Pessoas bloqueadas", "/pessoas-bloqueadas"],
] as const;

export default function RelationshipListView({ kind, ownProfileId }: { kind: Kind; ownProfileId: number }) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [photos, setPhotos] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const meta = titles[kind];
  const cacheKey = String(ownProfileId) + ":" + kind;

  const load = useCallback(async (force = false) => {
    const cached = cache.get(cacheKey);
    if (!force && cached && cached.expiresAt > Date.now()) {
      setProfiles(cached.profiles);
      setPhotos(cached.photos);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const supabase = createClient();
      const { data, error: listError } = await supabase.rpc(meta.rpc);
      if (listError) throw listError;
      const items = (data ?? []) as Profile[];
      const [{ data: photoData, error: photoError }, { data: distanceRows, error: distanceError }] = items.length === 0
        ? [{ data: [], error: null }, { data: [], error: null }]
        : await Promise.all([
            supabase.rpc("discover_profile_photos_for_profiles", { p_profile_ids: items.map((item) => item.profile_id) }),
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
      const allowed = new Set(items.map((item) => item.profile_id));
      const photoMap: Record<number, string> = {};
      for (const photo of [...((photoData ?? []) as Photo[])].sort((a, b) => a.photo_position - b.photo_position)) {
        if (allowed.has(photo.profile_id) && photoMap[photo.profile_id] === undefined) photoMap[photo.profile_id] = photo.photo_path;
      }
      setProfiles(profilesWithDistance);
      setPhotos(photoMap);
      cache.set(cacheKey, { profiles: profilesWithDistance, photos: photoMap, expiresAt: Date.now() + 90_000 });
    } catch (cause) {
      console.error("Could not load relationship list", cause);
      setError("Não foi possível carregar esta lista. Tente atualizar.");
    } finally {
      setLoading(false);
    }
  }, [meta.rpc, cacheKey]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onChanged = () => { cache.delete(cacheKey); };
    window.addEventListener("incluna:interactions-changed", onChanged);
    return () => window.removeEventListener("incluna:interactions-changed", onChanged);
  }, [cacheKey]);

  async function unblock(profile: Profile) {
    if (busyId !== null) return;
    if (!window.confirm("Desbloquear este perfil? Se ainda houver curtidas ou Match válidos, a relação anterior será restaurada.")) return;
    setBusyId(profile.profile_id);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      const { error: actionError } = await supabase.rpc("unblock_profile", { p_target_profile_id: profile.profile_id });
      if (actionError) throw actionError;
      const next = profiles.filter((item) => item.profile_id !== profile.profile_id);
      setProfiles(next);
      cache.set(cacheKey, { profiles: next, photos, expiresAt: Date.now() + 90_000 });
      cache.delete(String(ownProfileId) + ":matches");
      cache.delete(String(ownProfileId) + ":incoming");
      cache.delete(String(ownProfileId) + ":sent");
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      setNotice("Perfil desbloqueado. A relação anterior foi restaurada quando ainda era válida.");
    } catch (cause) {
      console.error("Could not unblock profile", cause);
      setError("Não foi possível desbloquear este perfil. Tente novamente.");
    } finally { setBusyId(null); }
  }

  async function incomingAction(profile: Profile, action: "like" | "pass") {
    if (busyId !== null || ownProfileId === null) return;
    setBusyId(profile.profile_id);
    setError("");
    try {
      const supabase = createClient();
      const result = action === "like"
        ? await supabase.from("likes").insert({ from_id: ownProfileId, to_id: profile.profile_id })
        : await supabase.rpc("pass_profile", { p_target_profile_id: profile.profile_id });
      if (result.error && !(action === "like" && result.error.code === "23505")) throw result.error;
      const next = profiles.filter((item) => item.profile_id !== profile.profile_id);
      setProfiles(next);
      cache.set(cacheKey, { profiles: next, photos, expiresAt: Date.now() + 90_000 });
      cache.delete(String(ownProfileId) + ":matches");
      cache.delete(String(ownProfileId) + ":sent");
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      setNotice(action === "like" ? "Curtida enviada. Se o interesse for mútuo, vocês terão um Match." : "Perfil passado.");
    } catch (cause) {
      console.error("Could not update incoming like", cause);
      setError("Não foi possível concluir esta ação. Tente novamente.");
    } finally { setBusyId(null); }
  }

  function actionComplete(profile: Profile, action: "unmatch" | "cancel-like" | "block" | "report") {
    if (action === "report") { setNotice("Denúncia enviada."); return; }
    const next = profiles.filter((item) => item.profile_id !== profile.profile_id);
    setProfiles(next);
    setNotice(action === "unmatch" ? "Match desfeito." : action === "cancel-like" ? "Curtida cancelada." : "Perfil bloqueado.");
    cache.set(cacheKey, { profiles: next, photos, expiresAt: Date.now() + 90_000 });
    cache.delete(String(ownProfileId) + ":matches"); cache.delete(String(ownProfileId) + ":incoming"); cache.delete(String(ownProfileId) + ":sent");
  }

  return (
    <main className="app-shell">
      <aside className={"sidebar " + (sidebarOpen ? "" : "is-collapsed")}>
        <Link className="brand" href="/" aria-label="Incluna início"><span className="brand-mark" aria-hidden="true"><img src="/incluna-logo.svg" alt="" /></span><span>incluna</span></Link>
        <button className="sidebar-toggle" type="button" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? "Recolher navegação" : "Expandir navegação"} aria-expanded={sidebarOpen}><span aria-hidden="true">{sidebarOpen ? "←" : "→"}</span></button>
        <div className="sidebar-intro"><span className="eyebrow">ENCONTRE SUA SINTONIA</span><h1>Conexões que fazem sentido.</h1><p>Mais afinidade. Menos julgamentos.</p></div>
        <nav className="main-nav" aria-label="Navegação principal">
          {nav.map(([icon, label, href]) => <Link key={href} className={"nav-link " + (href === (kind === "matches" ? "/matches" : kind === "incoming" ? "/curtidas-recebidas" : kind === "sent" ? "/curtidas-enviadas" : "/pessoas-bloqueadas") ? "active" : "")} href={href}><span>{icon}</span> {label}</Link>)}
        </nav>
        <div className="filter-panel passed-sidebar-note"><div className="filter-heading"><div><span className="eyebrow">SUAS CONEXÕES</span><h2>{meta.title}</h2></div><span className="filter-icon">♡</span></div><p>{meta.description}</p></div>
        <div className="sidebar-bottom"><div className="prototype-label"><span /> Ambiente de desenvolvimento</div></div>
      </aside>
      <div className="main-column">
        <header className="topbar"><div className="breadcrumb"><Link href="/" className="breadcrumb-home">Incluna</Link> <span>/</span> {meta.title}</div><div className="topbar-right"><DonationNavLink /><Link className="messages-link" href="/chat">Mensagens <span aria-hidden="true">✉</span></Link><Link className="profile-link" href="/perfil">Perfil <span>↗</span></Link><Link className="settings-link" href="/configuracoes" aria-label="Configurações" title="Configurações">⚙</Link></div></header>
        <div className="content-area passed-content">
          <section className="welcome-row"><div><span className="eyebrow">{meta.eyebrow}</span><h2>{meta.title}</h2></div><p>{meta.description}</p></section>
          <div className="passed-toolbar"><span>{profiles.length} {profiles.length === 1 ? "perfil" : "perfis"} nesta lista</span><button className="interaction-refresh-icon" type="button" onClick={() => void load(true)} disabled={loading || busyId !== null} aria-label="Atualizar lista" title="Atualizar lista"><span aria-hidden="true">⟳</span></button></div>
          {notice && <p className="passed-notice" role="status" aria-live="polite">{notice}</p>}
          {error && <p className="passed-error" role="alert">{error}</p>}
          {loading ? <div className="passed-empty"><span className="sparkle">✧</span><strong>Carregando...</strong></div> : profiles.length ? (
            <div className="passed-grid relationship-list-grid">
              {profiles.map((profile) => {
                const name = typeof profile.public_data.Name === "string" ? profile.public_data.Name : "Perfil sem nome público";
                const details = [profile.public_data.Age, profile.public_data.City].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
                const path = photos[profile.profile_id];
                const photoUrl = path ? "/api/discovery-photos?path=" + encodeURIComponent(path) : null;
                return <article className="passed-card" key={profile.profile_id}>
                  {kind !== "blocked" && <ProfileActionMenu targetProfileId={profile.profile_id} ownProfileId={ownProfileId} context={kind === "matches" ? "match" : kind === "sent" ? "sent-like" : "incoming"} disabled={busyId !== null} onComplete={(action) => actionComplete(profile, action)} />}
                  <Link className="profile-card-click-overlay" href={"/perfil/" + profile.profile_id} aria-label={"Visualizar perfil de " + name} />
                  <div className="passed-card-photo">{photoUrl ? <img src={photoUrl} alt={"Foto de " + name} loading="lazy" decoding="async" /> : <span className="photo-placeholder-mark">i</span>}{typeof profile.public_data.Distance === "number" && <span className="profile-distance-badge">{profile.public_data.Distance < 1 ? "<1 km" : Math.round(profile.public_data.Distance) + " km"}</span>}<span className="passed-card-label">{kind === "matches" ? "Match" : kind === "incoming" ? "Curtiu você" : kind === "sent" ? "Curtida enviada" : "Bloqueado"}</span></div>
                  <div className="passed-card-body"><div className="passed-card-heading"><h3>{name}</h3>{details && <span>{details}</span>}</div><div className="passed-card-actions">
                    {kind === "matches" && <Link className="passed-like-button" href={"/chat?profileId=" + profile.profile_id}>Abrir conversa</Link>}
                    {kind === "incoming" && <><button className="passed-like-button" type="button" disabled={busyId !== null} onClick={() => void incomingAction(profile, "like")}>♡ Curtir de volta</button><button className="passed-restore-button" type="button" disabled={busyId !== null} onClick={() => void incomingAction(profile, "pass")}>Passar</button></>}
                    {kind === "blocked" && <button className="passed-restore-button" type="button" disabled={busyId !== null} onClick={() => void unblock(profile)}>{busyId === profile.profile_id ? "Aguarde..." : "Desbloquear"}</button>}
                    {kind === "sent" && <span className="interaction-match-confirmed">Você curtiu este perfil</span>}
                  </div></div>
                </article>;
              })}
            </div>
          ) : <div className="passed-empty"><span className="sparkle">♡</span><strong>{error ? "Não foi possível exibir a lista." : "Sua lista está vazia."}</strong><p>{meta.empty}</p><Link href="/">Voltar para Descobrir</Link></div>}
          <footer className="page-footer"><span>INCLUNA <i>·</i> CONEXÕES COM RESPEITO E LIBERDADE</span><span>Privacidade em primeiro lugar</span></footer>
        </div>
      </div>
    </main>
  );
}
