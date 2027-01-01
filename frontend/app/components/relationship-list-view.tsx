"use client";

/* eslint-disable @next/next/no-img-element -- Images are served directly from Supabase; keep delivery independent of Next.js image optimization. */

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatLocationDistance } from "@/lib/location-distance";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";
import MobileCardNavigation from "@/app/components/mobile-card-navigation";
import { DonationNavLink } from "@/app/components/donation-nav-link";
import { SuperLikesBalance } from "@/app/components/super-likes-balance";
import { ProfileCardActions } from "@/app/components/profile-card-actions";

type Kind = "matches" | "incoming" | "sent" | "super" | "blocked";
type Profile = { profile_id: number; public_data: Record<string, unknown>; blocked_at?: string };
type Photo = { profile_id: number; photo_path: string; photo_position: number };
type CacheEntry = { profiles: Profile[]; photos: Record<number, string>; expiresAt: number };
const cache = new Map<string, CacheEntry>();
if (typeof window !== "undefined") window.addEventListener("incluna:interactions-changed", () => cache.clear());
const titles: Record<Kind, { title: string; eyebrow: string; description: string; empty: string; rpc: "list_my_matches" | "list_incoming_likes" | "list_my_sent_likes" | "list_my_super_likes" | "list_my_blocked_profiles" }> = {
  matches: { title: "Matches", eyebrow: "MUTUAL CONNECTIONS", description: "People you have shown interest in and who have shown interest in you.", empty: "Your matches will appear here when there is mutual interest.", rpc: "list_my_matches" },
  incoming: { title: "People Who Like You", eyebrow: "PEOPLE INTERESTED", description: "People who liked your profile and are waiting for your decision.", empty: "When someone likes you, their profile will appear here.", rpc: "list_incoming_likes" },
  sent: { title: "Sent Likes", eyebrow: "YOUR INTEREST", description: "People you liked who have not matched with you yet.", empty: "The likes you send will appear here.", rpc: "list_my_sent_likes" },
  super: { title: "Super Likes", eyebrow: "EXTRA INTEREST", description: "Profiles you have sent a Super Like to.", empty: "Your sent Super Likes will appear here.", rpc: "list_my_super_likes" },
  blocked: { title: "Blocked People", eyebrow: "YOUR CONTROL", description: "Profiles you have blocked. You can unblock them to restore the previous connection, if it is still valid.", empty: "You have not blocked anyone yet.", rpc: "list_my_blocked_profiles" },
};
const nav = [
  ["◈", "Discover", "/"],
  ["✧", "Recommendations", "/recomendacoes"],
  ["↶", "Passed Profiles", "/perfis-passados"],
  ["♡", "Matches", "/matches"],
  ["↙", "People Who Like You", "/curtidas-recebidas"],
  ["↗", "Sent Likes", "/curtidas-enviadas"],
  ["✧", "Super Likes", "/super-likes"],
  ["⊘", "Blocked People", "/pessoas-bloqueadas"],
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
      const distanceByProfile = new Map(((distanceRows ?? []) as Array<{ profile_id: number; distance_km: string }>).map((row) => [row.profile_id, row.distance_km]));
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
      const rpcError = cause as { code?: string; message?: string; details?: string; hint?: string };
      console.error("Could not load relationship list", {
        code: rpcError?.code ?? null,
        message: rpcError?.message ?? (cause instanceof Error ? cause.message : String(cause)),
        details: rpcError?.details ?? null,
        hint: rpcError?.hint ?? null,
      });
      const missingRpc = rpcError?.code === "PGRST202" || rpcError?.code === "42883";
      setError(
        missingRpc
          ? "This list is unavailable because the required database migration has not been applied."
          : "Could not load this list. Please try refreshing."
      );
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
    if (!window.confirm("Unblock this profile? If valid likes or a match still exist, the previous connection will be restored.")) return;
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
      setNotice("Profile unblocked. The previous connection was restored if it was still valid.");
    } catch (cause) {
      console.error("Could not unblock profile", cause);
      setError("Could not unblock this profile. Please try again.");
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
      setNotice(action === "like" ? "Like sent. If the interest is mutual, you will become a match." : "Profile passed.");
    } catch (cause) {
      console.error("Could not update incoming like", cause);
      setError("Could not complete this action. Please try again.");
    } finally { setBusyId(null); }
  }

  async function runCardAction(profile: Profile, action: "pass" | "super" | "like") {
    if (busyId !== null) return;
    setBusyId(profile.profile_id); setError(""); setNotice("");
    try {
      const supabase = createClient();
      if (action === "pass") {
        const { error: actionError } = await supabase.rpc("pass_profile", { p_target_profile_id: profile.profile_id });
        if (actionError) throw actionError;
      } else if (action === "super") {
        const { error: actionError } = await supabase.rpc("send_super_like", { p_target_profile_id: profile.profile_id });
        if (actionError) throw actionError;
      } else {
        const { error: actionError } = await supabase.from("likes").insert({ from_id: ownProfileId, to_id: profile.profile_id });
        if (actionError && actionError.code !== "23505") throw actionError;
      }
      const next = profiles.filter((item) => item.profile_id !== profile.profile_id);
      setProfiles(next);
      cache.set(cacheKey, { profiles: next, photos, expiresAt: Date.now() + 90_000 });
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      setNotice(action === "pass" ? "Profile passed." : action === "super" ? "Super Like sent." : "Like sent.");
    } catch (cause) {
      console.error("Could not complete profile action", cause);
      setError(cause instanceof Error && cause.message.includes("No Super Likes available") ? "No Super Likes remaining." : "Could not complete this action. Please try again.");
    } finally { setBusyId(null); }
  }

  function actionComplete(profile: Profile, action: "unmatch" | "cancel-like" | "block" | "report") {
    if (action === "report") { setNotice("Report submitted."); return; }
    const next = profiles.filter((item) => item.profile_id !== profile.profile_id);
    setProfiles(next);
    setNotice(action === "unmatch" ? "Match removed." : action === "cancel-like" ? "Like canceled." : "Profile blocked.");
    cache.set(cacheKey, { profiles: next, photos, expiresAt: Date.now() + 90_000 });
    cache.delete(String(ownProfileId) + ":matches"); cache.delete(String(ownProfileId) + ":incoming"); cache.delete(String(ownProfileId) + ":sent");
  }

  return (
    <main className="app-shell">
      <MobileCardNavigation />
      <aside className={"sidebar " + (sidebarOpen ? "" : "is-collapsed")}>
        <Link className="brand" href="/" aria-label="Incluna home"><span className="brand-mark" aria-hidden="true"><img src="/incluna-logo.svg" alt="" /></span><span>incluna</span></Link>
        <button className="sidebar-toggle" type="button" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? "Collapse navigation" : "Expand navigation"} aria-expanded={sidebarOpen}><span aria-hidden="true">{sidebarOpen ? "←" : "→"}</span></button>
        <div className="sidebar-intro"><span className="eyebrow">FIND YOUR CONNECTION</span><h1>Connections that make sense.</h1><p>More compatibility. Less judgment.</p></div>
        <nav className="main-nav" aria-label="Main navigation">
          {nav.map(([icon, label, href]) => <Link key={href} className={"nav-link " + (href === (kind === "matches" ? "/matches" : kind === "incoming" ? "/curtidas-recebidas" : kind === "sent" ? "/curtidas-enviadas" : kind === "super" ? "/super-likes" : "/pessoas-bloqueadas") ? "active" : "")} href={href}><span>{icon}</span> {label}</Link>)}
        </nav>
        <div className="filter-panel passed-sidebar-note"><div className="filter-heading"><div><span className="eyebrow">YOUR CONNECTIONS</span><h2>{meta.title}</h2></div><span className="filter-icon">♡</span></div><p>{meta.description}</p></div>
        <div className="sidebar-bottom"><div className="prototype-label"><span /> Development environment</div></div>
      </aside>
      <div className="main-column">
        <header className="topbar"><div className="breadcrumb"><Link href="/" className="breadcrumb-home">Incluna</Link> <span>/</span> {meta.title}</div><div className="topbar-right"><DonationNavLink /><SuperLikesBalance /><Link className="messages-link" href="/chat">Messages <span aria-hidden="true">✉</span></Link><Link className="profile-link" href="/perfil">Profile <span>↗</span></Link><Link className="settings-link" href="/configuracoes" aria-label="Settings" title="Settings">⚙</Link></div></header>
        <div className="content-area passed-content">
          <section className="welcome-row"><div><span className="eyebrow">{meta.eyebrow}</span><h2>{meta.title}</h2></div><p>{meta.description}</p></section>
          <div className="passed-toolbar"><span>{profiles.length} {profiles.length === 1 ? "profile" : "profiles"} in this list</span><button className="interaction-refresh-icon" type="button" onClick={() => void load(true)} disabled={loading || busyId !== null} aria-label="Refresh list" title="Refresh list"><span aria-hidden="true">⟳</span></button></div>
          {notice && <p className="passed-notice" role="status" aria-live="polite">{notice}</p>}
          {error && <p className="passed-error" role="alert">{error}</p>}
          {loading ? <div className="passed-empty"><span className="sparkle">✧</span><strong>Loading...</strong></div> : profiles.length ? (
            <div className="passed-grid relationship-list-grid">
              {profiles.map((profile) => {
                const name = typeof profile.public_data.Name === "string" ? profile.public_data.Name : "Profile without a public name";
                const details = [profile.public_data.Age].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
                const path = photos[profile.profile_id];
                const photoUrl = path ? "/api/discovery-photos?path=" + encodeURIComponent(path) : null;
                return <article className="passed-card" key={profile.profile_id}>
                  {kind !== "blocked" && kind !== "super" && <ProfileActionMenu targetProfileId={profile.profile_id} ownProfileId={ownProfileId} context={kind === "matches" ? "match" : kind === "sent" ? "sent-like" : "incoming"} disabled={busyId !== null} onComplete={(action) => actionComplete(profile, action)} />}
                  <Link className="profile-card-click-overlay" href={"/perfil/" + profile.profile_id} aria-label={"View profile of " + name} />
                  <div className="passed-card-photo">{photoUrl ? <img src={photoUrl} alt={"Photo of " + name} loading="lazy" decoding="async" /> : <span className="photo-placeholder-mark">i</span>}{typeof profile.public_data.Distance === "string" && <span className="profile-distance-badge">{formatLocationDistance(profile.public_data.Distance)}</span>}<span className="passed-card-label">{kind === "matches" ? "Match" : kind === "incoming" ? "Liked you" : kind === "sent" ? "Like sent" : kind === "super" ? "Super Like sent" : "Blocked"}</span></div>
                  <div className="passed-card-body"><div className="passed-card-heading"><h3>{name}</h3>{details && <span>{details}</span>}</div><div className="passed-card-actions">
                    {kind === "matches" && <Link className="passed-like-button" href={"/chat?profileId=" + profile.profile_id}>Open conversation</Link>}
                    {kind === "blocked" && <button className="passed-restore-button blocked-unblock-button" type="button" disabled={busyId !== null} onClick={() => void unblock(profile)}>{busyId === profile.profile_id ? "Please wait..." : "Unblock"}</button>}
                    {kind !== "matches" && kind !== "blocked" && <ProfileCardActions compact disabled={busyId !== null}
                      onPass={() => void runCardAction(profile, "pass")}
                      onSuperLike={() => void runCardAction(profile, "super")}
                      onLike={() => void runCardAction(profile, "like")}
                      onMessage={() => window.location.assign("/chat?requestProfileId=" + encodeURIComponent(String(profile.profile_id)))} />}
                  </div></div>
                </article>;
              })}
            </div>
          ) : <div className="passed-empty"><span className="sparkle">♡</span><strong>{error ? "Could not display the list." : "Your list is empty."}</strong><p>{meta.empty}</p><Link href="/">Back to Discover</Link></div>}
          <footer className="page-footer"><span>INCLUNA <i>·</i> CONNECTIONS WITH RESPECT AND FREEDOM</span><span>Privacy comes first</span></footer>
        </div>
      </div>
    </main>
  );
}
