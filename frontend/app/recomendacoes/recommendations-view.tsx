"use client";

/* eslint-disable @next/next/no-img-element -- Images are served directly from Supabase; keep delivery independent of Next.js image optimization. */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatLocationDistance } from "@/lib/location-distance";
import { rankRecommendationCandidates } from "@/lib/compatibility";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";
import { ProfileCardActions } from "@/app/components/profile-card-actions";
import { DonationNavLink } from "@/app/components/donation-nav-link";
import { SuperLikesBalance } from "@/app/components/super-likes-balance";
import MobileCardNavigation from "@/app/components/mobile-card-navigation";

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
  const [busyId, setBusyId] = useState<number | null>(null);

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
          ((distanceRows ?? []) as Array<{ profile_id: number; distance_km: string }>).map((row) => [row.profile_id, row.distance_km]),
        );
        candidatesWithDistance = candidates.map((profile) => ({
          ...profile,
          public_data: {
            ...profile.public_data,
            ...(distanceByProfile.has(profile.profile_id) ? { Distance: distanceByProfile.get(profile.profile_id) } : {}),
          },
        }));
      }
      const nextRanked = rankRecommendationCandidates(ownProfileData, candidatesWithDistance).sort((a, b) => {
        const sentToViewer = Number(Boolean(b.profile.public_data.SuperLikedYou)) - Number(Boolean(a.profile.public_data.SuperLikedYou));
        if (sentToViewer !== 0) return sentToViewer;
        return Number(b.profile.public_data.SuperLikeCount ?? 0) - Number(a.profile.public_data.SuperLikeCount ?? 0);
      });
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
      setError("Could not load recommendations. Please try refreshing.");
    } finally { setLoading(false); }
  }, [ownProfileId, ownProfileData]);

  useEffect(() => { void load(); }, [load]);

  async function handleRecommendationDecision(profileId: number, action: "like" | "pass") {
    if (busyId !== null) return;
    setBusyId(profileId);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      const result = action === "like"
        ? await supabase.from("likes").insert({ from_id: ownProfileId, to_id: profileId })
        : await supabase.rpc("pass_profile", { p_target_profile_id: profileId });
      if (result.error && !(action === "like" && result.error.code === "23505")) throw result.error;
      const next = ranked.filter((item) => item.profile.profile_id !== profileId);
      setRanked(next);
      cache.set(ownProfileId, { ranked: next, photos, expiresAt: Date.now() + 90_000 });
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      setNotice(action === "like" ? "Like sent." : "Profile passed.");
    } catch (cause) {
      console.error("Could not update recommendation", cause);
      setError("Could not complete this action. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function sendSuperLike(profileId: number) {
    if (busyId !== null) return;
    setBusyId(profileId); setError(""); setNotice("");
    try {
      const supabase = createClient();
      const { error: actionError } = await supabase.rpc("send_super_like", { p_target_profile_id: profileId });
      if (actionError) throw actionError;
      const next = ranked.filter((item) => item.profile.profile_id !== profileId);
      setRanked(next); cache.set(ownProfileId, { ranked: next, photos, expiresAt: Date.now() + 90_000 });
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      window.dispatchEvent(new Event("incluna:super-likes-changed"));
      setNotice("Super Like sent.");
    } catch (cause) {
      console.error("Could not send Super Like", cause);
      setError(cause instanceof Error && cause.message.includes("No Super Likes available") ? "No Super Likes remaining." : "Could not send your Super Like. Please try again.");
    } finally { setBusyId(null); }
  }

  function handleAction(profileId: number, action: "unmatch" | "cancel-like" | "block" | "report") {
    if (action === "report") { setNotice("Report submitted."); return; }
    if (action === "block") {
      const next = ranked.filter((item) => item.profile.profile_id !== profileId);
      setRanked(next); cache.delete(ownProfileId);
    }
  }

  return (
    <main className="app-shell">
      <MobileCardNavigation />
      <aside className={"sidebar " + (sidebarOpen ? "" : "is-collapsed")}>
        <Link className="brand" href="/" aria-label="Incluna home"><span className="brand-mark" aria-hidden="true"><img src="/incluna-logo.svg" alt="" /></span><span>Incluna</span></Link>
        <button className="sidebar-toggle" type="button" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? "Collapse navigation" : "Expand navigation"} aria-expanded={sidebarOpen}><span aria-hidden="true">{sidebarOpen ? "←" : "→"}</span></button>
        <div className="sidebar-intro"><span className="eyebrow">FIND YOUR CONNECTION</span><h1>Connections that make sense.</h1><p>More compatibility. Less judgment.</p></div>
        <nav className="main-nav" aria-label="Main navigation">
          <Link className="nav-link" href="/"><span>◈</span> Discover</Link>
          <Link className="nav-link active" href="/recomendacoes" aria-current="page"><span>✧</span> Recommendations</Link>
          <Link className="nav-link" href="/perfis-passados"><span>↶</span> Passed Profiles</Link>
          <Link className="nav-link" href="/matches"><span>♡</span> Matches</Link>
          <Link className="nav-link" href="/curtidas-recebidas"><span>↙</span> People Who Like You</Link>
          <Link className="nav-link" href="/curtidas-enviadas"><span>↗</span> Sent Likes</Link>
          <Link className="nav-link" href="/pessoas-bloqueadas"><span>⊘</span> Blocked people</Link>
        </nav>
        <div className="filter-panel passed-sidebar-note"><div className="filter-heading"><div><span className="eyebrow">CURATION</span><h2>Recommendations</h2></div><span className="filter-icon">✧</span></div><p>Profiles organized by similarity between public answers, without predicting romantic compatibility.</p></div>
        <div className="sidebar-bottom"><div className="prototype-label"><span /> Development environment</div></div>
      </aside>
      <div className="main-column">
        <header className="topbar"><div className="breadcrumb"><Link href="/" className="breadcrumb-home">Incluna</Link> <span>/</span> Recommendations</div><div className="topbar-right"><DonationNavLink /><SuperLikesBalance /><Link className="messages-link" href="/chat">Messages <span aria-hidden="true">✉</span></Link><Link className="profile-link" href="/perfil">Profile <span>↗</span></Link><Link className="settings-link" href="/configuracoes" aria-label="Settings" title="Settings">⚙</Link></div></header>
        <div className="content-area passed-content">
          <section className="welcome-row"><div><span className="eyebrow">PROFILE CURATION</span><h2>Profiles with similar answers</h2></div><p>Recommendations prioritize similarities in goals, zodiac signs, and personality systems using available public data.</p></section>
          <div className="passed-toolbar"><span>{ranked.length} {ranked.length === 1 ? "recommended profile" : "recommended profiles"}</span><button className="interaction-refresh-icon" type="button" onClick={() => void load(true)} disabled={loading} aria-label="Refresh recommendations" title="Refresh recommendations">⟳</button></div>
          {notice && <p className="passed-notice" role="status">{notice}</p>}
          {error && <p className="passed-error" role="alert">{error}</p>}
          {loading ? <div className="passed-empty"><span className="sparkle">✧</span><strong>Organizing recommendations...</strong></div> : ranked.length ? (
            <div className="passed-grid relationship-list-grid">
              {ranked.map(({ profile }) => {
                const name = typeof profile.public_data.Name === "string" ? profile.public_data.Name : "Profile without a public name";
                const details = [profile.public_data.Age].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
                const path = photos[profile.profile_id];
                return <article className={"passed-card" + (profile.public_data.SuperLikedYou === true ? " has-super-like" : "")} key={profile.profile_id}>
                  <ProfileActionMenu targetProfileId={profile.profile_id} ownProfileId={ownProfileId} context="discovery" onComplete={(action) => handleAction(profile.profile_id, action)} />
                  <Link className="profile-card-click-overlay" href={"/perfil/" + profile.profile_id} aria-label={"View full profile of " + name} />
                  <div className="passed-card-photo">{path ? <img src={"/api/discovery-photos?path=" + encodeURIComponent(path)} alt="" loading="lazy" decoding="async" /> : <span className="photo-placeholder-mark">i</span>}{typeof profile.public_data.Distance === "string" && <span className="profile-distance-badge">{formatLocationDistance(profile.public_data.Distance)}</span>}<span className="passed-card-label">Recommended</span></div>
                  <div className="passed-card-body">
                    <div>
                      <div className="passed-card-heading"><h3>{name}</h3><span>{details || "Limited public information"}</span></div>
                    </div>
                    <div className="passed-card-actions">
                      <ProfileCardActions compact disabled={busyId !== null}
                        onPass={() => void handleRecommendationDecision(profile.profile_id, "pass")}
                        onSuperLike={() => void sendSuperLike(profile.profile_id)}
                        onLike={() => void handleRecommendationDecision(profile.profile_id, "like")}
                        onMessage={() => window.location.assign("/chat?requestProfileId=" + encodeURIComponent(String(profile.profile_id)))} />
                    </div>
                  </div>
                </article>;
              })}
            </div>
          ) : <div className="passed-empty"><span className="sparkle">✧</span><strong>No recommendations available right now.</strong><p>Recommendations will appear when there are public profiles with comparable answers.</p><Link href="/">Back to Discover</Link></div>}
          <footer className="page-footer"><span>INCLUNA <i>·</i> CONNECTIONS WITH RESPECT AND FREEDOM</span><span>Privacy comes first</span></footer>
        </div>
      </div>
    </main>
  );
}
