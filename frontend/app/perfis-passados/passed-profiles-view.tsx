"use client";

/* eslint-disable @next/next/no-img-element -- Images are served directly from Supabase; keep delivery independent of Next.js image optimization. */

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatLocationDistance } from "@/lib/location-distance";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";
import { ProfileCardActions } from "@/app/components/profile-card-actions";
import MobileCardNavigation from "@/app/components/mobile-card-navigation";
import { SuperLikesBalance } from "@/app/components/super-likes-balance";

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
      if (!user) throw new Error("Session not found.");
      const { data: ownProfile, error: ownProfileError } = await supabase.from("people").select("id").eq("user_id", user.id).maybeSingle();
      if (ownProfileError || !ownProfile) throw new Error("Profile not found.");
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
      const distanceByProfile = new Map(((distanceRows ?? []) as Array<{ profile_id: number; distance_km: string }>).map((row) => [row.profile_id, row.distance_km]));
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
      setError("Could not load your passed profiles. Please try again.");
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
    setCarouselPage((current) => Math.min(current, Math.max(0, Math.ceil(profiles.length / 4) - 1)));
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
      setNotice(matched ? "It is a Match! You liked each other." : "Like sent. The profile was removed from your passed list.");
    } catch (cause) {
      console.error("Could not like passed profile", cause);
      setError("Could not send the like. The profile remains on your list.");
    } finally {
      setActingId(null);
    }
  }

  async function superLikeProfile(profile: PassedProfile) {
    if (actingId !== null) return;
    setActingId(profile.profile_id); setNotice(""); setError("");
    try {
      const supabase = createClient();
      const { error: actionError } = await supabase.rpc("send_super_like", { p_target_profile_id: profile.profile_id });
      if (actionError) throw actionError;
      setProfiles((current) => current.filter((item) => item.profile_id !== profile.profile_id));
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      window.dispatchEvent(new Event("incluna:super-likes-changed"));
      setNotice("Super Like sent. The profile was removed from Passed Profiles.");
    } catch (cause) {
      console.error("Could not send Super Like from passed profiles", cause);
      setError(cause instanceof Error && cause.message.includes("No Super Likes available") ? "No Super Likes remaining." : "Could not send your Super Like. Please try again.");
    } finally { setActingId(null); }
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
      setNotice("Profile restored. It may appear again when you refresh Discover.");
    } catch (cause) {
      console.error("Could not restore passed profile", cause);
      setError("Could not restore the profile. Please try again.");
    } finally {
      setActingId(null);
    }
  }

  return (
    <main className="app-shell">
      <MobileCardNavigation />
      <aside className={"sidebar " + (sidebarOpen ? "" : "is-collapsed") + (sidebarScrolling ? " is-scrolling" : "")} onScroll={handleSidebarScroll}>
        <Link className="brand" href="/" aria-label="Incluna home">
          <span className="brand-mark" aria-hidden="true"><img src="/incluna-logo.svg" alt="" /></span>
          <span>incluna</span>
        </Link>
        <button className="sidebar-toggle" type="button" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? "Collapse navigation" : "Expand navigation"} aria-expanded={sidebarOpen} title={sidebarOpen ? "Collapse navigation" : "Expand navigation"}><span aria-hidden="true">{sidebarOpen ? "←" : "→"}</span></button>
        <div className="sidebar-intro">
          <span className="eyebrow">FIND YOUR CONNECTION</span>
          <h1>Connections that make sense.</h1>
          <p>More compatibility. Less judgment.</p>
        </div>
        <nav className="main-nav" aria-label="Main navigation">
          <Link className="nav-link" href="/"><span>◈</span> Discover</Link>
          <Link className="nav-link" href="/recomendacoes"><span>✧</span> Recommendations</Link>
          <Link className="nav-link active" href="/perfis-passados" aria-current="page"><span>↶</span> Passed Profiles</Link>
          <Link className="nav-link" href="/matches"><span>♡</span> Matches</Link>
          <Link className="nav-link" href="/curtidas-recebidas"><span>↙</span> People Who Like You</Link>
          <Link className="nav-link" href="/curtidas-enviadas"><span>↗</span> Sent Likes</Link>
          <Link className="nav-link" href="/pessoas-bloqueadas"><span>⊘</span> Blocked people</Link>
        </nav>
        <div className="filter-panel passed-sidebar-note">
          <div className="filter-heading">
            <div><span className="eyebrow">YOUR CHOICES</span><h2>Passed Profiles</h2></div>
            <span className="filter-icon">↶</span>
          </div>
          <p>Profiles you chose to remove from Discover. You can reconsider or show interest again.</p>
        </div>
        <div className="sidebar-bottom">
          <div className="prototype-label"><span /> Development environment</div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="breadcrumb"><Link href="/" className="breadcrumb-home">Incluna</Link> <span>/</span> Passed Profiles</div>
          <div className="topbar-right">
            <SuperLikesBalance /><Link className="messages-link" href="/chat">Messages <span aria-hidden="true">✉</span></Link>
            <Link className="profile-link" href="/perfil">Profile <span>↗</span></Link>
            <Link className="settings-link" href="/configuracoes" aria-label="Settings" title="Settings">⚙</Link>
          </div>
        </header>

        <div className="content-area passed-content">
          <section className="welcome-row">
            <div>
              <span className="eyebrow">DISCOVERY HISTORY</span>
              <h2>Passed Profiles</h2>
            </div>
            <p>Your decisions remain under your control. You can like someone or restore a profile to Discover.</p>
          </section>

          <div className="passed-toolbar">
            <span>{profiles.length} {profiles.length === 1 ? "profile" : "profiles"} on your list</span>
            <button className="interaction-refresh-icon" type="button" onClick={() => void loadProfiles()} disabled={loading || actingId !== null} aria-label="Refresh passed profiles" title="Refresh passed profiles"><span aria-hidden="true">⟳</span></button>
          </div>

          {notice && <p className="passed-notice" role="status" aria-live="polite">{notice}</p>}
          {error && <p className="passed-error" role="alert">{error}</p>}

          {loading ? (
            <div className="passed-empty"><span className="sparkle">✧</span><strong>Loading your passed profiles...</strong></div>
          ) : profiles.length > 0 ? (
            <div className="passed-carousel">
              <button className="interaction-carousel-arrow" type="button" aria-label="Previous profiles" onClick={() => setCarouselPage((current) => Math.max(0, current - 1))} disabled={carouselPage === 0}>‹</button>
              <div className="passed-grid">
              {profiles.slice(carouselPage * 4, carouselPage * 4 + 4).map((profile) => {
                const name = typeof profile.public_data.Name === "string" ? profile.public_data.Name : "Profile without a public name";
                const details = [profile.public_data.Age].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
                const photoPath = photos[profile.profile_id];
                const photoUrl = photoPath ? "/api/discovery-photos?path=" + encodeURIComponent(photoPath) : null;
                return (
                  <article className="passed-card" key={profile.profile_id}>
                    <ProfileActionMenu targetProfileId={profile.profile_id} ownProfileId={ownProfileId} context="passed" disabled={actingId !== null} onComplete={(action) => { if (action === "block") setProfiles((current) => current.filter((item) => item.profile_id !== profile.profile_id)); }} />
                    <Link className="profile-card-click-overlay" href={"/perfil/" + profile.profile_id} aria-label={"View profile of " + name} />
                    <div className="passed-card-photo">
                      {photoUrl ? <img src={photoUrl} alt={"Photo of " + name} /> : <span className="photo-placeholder-mark">i</span>}
                      {typeof profile.public_data.Distance === "string" && <span className="profile-distance-badge">{formatLocationDistance(profile.public_data.Distance)}</span>}
                      <span className="passed-card-label">Passed profile</span>
                    </div>
                    <div className="passed-card-body">
                      <div className="passed-card-heading">
                        <h3>{name}</h3>
                        {details && <span>{details}</span>}
                      </div>
                      <div className="passed-card-actions">
                        <ProfileCardActions compact disabled={actingId !== null}
                          onPass={() => void restoreProfile(profile)}
                          onSuperLike={() => void superLikeProfile(profile)}
                          onLike={() => void likeProfile(profile)}
                          onMessage={() => window.location.assign("/chat?requestProfileId=" + encodeURIComponent(String(profile.profile_id)))} />
                      </div>
                    </div>
                  </article>
                );
              })}
              </div>
              <button className="interaction-carousel-arrow" type="button" aria-label="Next profiles" onClick={() => setCarouselPage((current) => Math.min(Math.ceil(profiles.length / 4) - 1, current + 1))} disabled={carouselPage >= Math.ceil(profiles.length / 4) - 1}>›</button>
              {Math.ceil(profiles.length / 4) > 1 && <span className="interaction-carousel-page">{carouselPage + 1} / {Math.ceil(profiles.length / 4)}</span>}
            </div>
          ) : (
            <div className="passed-empty">
              <span className="sparkle">↶</span>
              <strong>{error ? "Could not display the list." : "Your list is empty."}</strong>
              <p>When you pass on a profile in Discover, it will appear here so you can reconsider later.</p>
              <Link href="/">Back to Discover</Link>
            </div>
          )}

          <footer className="page-footer">
            <span>INCLUNA <i>·</i> CONNECTIONS WITH RESPECT AND FREEDOM</span>
            <span>Privacy comes first</span>
          </footer>
        </div>
      </div>
    </main>
  );
}
