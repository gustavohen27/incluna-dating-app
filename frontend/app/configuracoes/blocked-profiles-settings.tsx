"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type BlockedProfile = { profile_id: number; public_data: Record<string, unknown>; blocked_at: string };
const blockedCache = new Map<string, { items: BlockedProfile[]; expiresAt: number }>();
if (typeof window !== "undefined") window.addEventListener("incluna:interactions-changed", () => blockedCache.clear());

export function BlockedProfilesSettings({ cacheKey }: { cacheKey: string }) {
  const [items, setItems] = useState<BlockedProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (force = false) => {
    const cached = blockedCache.get(cacheKey);
    if (!force && cached && cached.expiresAt > Date.now()) {
      setItems(cached.items); setLoading(false); return;
    }
    setLoading(true); setError("");
    try {
      const { data, error: queryError } = await createClient().rpc("list_my_blocked_profiles");
      if (queryError) throw queryError;
      const next = (data ?? []) as BlockedProfile[];
      setItems(next);
      blockedCache.set(cacheKey, { items: next, expiresAt: Date.now() + 90_000 });
    } catch (cause) {
      console.error("Could not load blocked profiles in settings", cause);
      setError("Could not load blocked people.");
    } finally { setLoading(false); }
  }, [cacheKey]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const invalidate = () => blockedCache.delete(cacheKey);
    window.addEventListener("incluna:interactions-changed", invalidate);
    return () => window.removeEventListener("incluna:interactions-changed", invalidate);
  }, [cacheKey]);

  async function unblock(profile: BlockedProfile) {
    if (busyId !== null) return;
    if (!window.confirm("Unblock this profile? If valid likes or a Match still exist, the previous connection may be restored.")) return;
    setBusyId(profile.profile_id); setError(""); setNotice("");
    try {
      const { error: actionError } = await createClient().rpc("unblock_profile", { p_target_profile_id: profile.profile_id });
      if (actionError) throw actionError;
      const next = items.filter((item) => item.profile_id !== profile.profile_id);
      setItems(next); blockedCache.set(cacheKey, { items: next, expiresAt: Date.now() + 90_000 });
      window.dispatchEvent(new Event("incluna:interactions-changed"));
      setNotice("Profile unblocked.");
    } catch (cause) {
      console.error("Could not unblock profile from settings", cause);
      setError("Could not unblock this profile. Please try again.");
    } finally { setBusyId(null); }
  }

  return (
    <section className="settings-security-section blocked-settings-section" aria-labelledby="blocked-settings-title">
      <h2 id="blocked-settings-title">Blocked people</h2>
      <p className="auth-description">Manage the profiles you have blocked. Previous likes and Matches will only be restored after unblocking if they are still valid.</p>
      <div className="blocked-settings-toolbar"><span>{items.length} {items.length === 1 ? "person blocked" : "people blocked"}</span><button type="button" onClick={() => void load(true)} disabled={loading || busyId !== null}>Refresh</button></div>
      {notice && <p className="profile-success" role="status">{notice}</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      {loading ? <p className="auth-description">Loading...</p> : items.length ? (
        <div className="blocked-settings-list">
          {items.map((item) => {
            const name = typeof item.public_data.Name === "string" ? item.public_data.Name : "Profile without a public name";
            const details = [item.public_data.Age, item.public_data.City].filter((value) => typeof value === "string" || typeof value === "number").join(" · ");
            return <div className="blocked-settings-item" key={item.profile_id}><div><strong>{name}</strong><span>{details || "Limited public information"}</span></div><button type="button" disabled={busyId !== null} onClick={() => void unblock(item)}>{busyId === item.profile_id ? "Please wait..." : "Unblock"}</button></div>;
          })}
        </div>
      ) : <p className="auth-description">Você não tem people blocked no momento.</p>}
      <Link className="blocked-settings-link" href="/pessoas-bloqueadas">Open full list</Link>
    </section>
  );
}
