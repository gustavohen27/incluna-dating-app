"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

let balanceCache: { value: number; expiresAt: number } | null = null;

export function SuperLikesBalance() {
  const [balance, setBalance] = useState<number | null>(balanceCache?.value ?? null);
  const [loading, setLoading] = useState(balanceCache === null);
  const load = useCallback(async (force = false) => {
    if (!force && balanceCache && balanceCache.expiresAt > Date.now()) {
      setBalance(balanceCache.value);
      setLoading(false);
      return;
    }
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("get_my_super_like_balance");
      if (error) throw error;
      const value = typeof data === "number" && Number.isFinite(data) ? Math.max(0, data) : 0;
      balanceCache = { value, expiresAt: Date.now() + 30_000 };
      setBalance(value);
    } catch (error) {
      console.error("Could not load Super Likes balance", error);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
    const refresh = () => { void load(true); };
    window.addEventListener("incluna:super-likes-changed", refresh);
    return () => window.removeEventListener("incluna:super-likes-changed", refresh);
  }, [load]);
  return (
    <div className="super-likes-balance">
      <Link href="/super-likes" className="super-likes-balance-link" aria-label={"Super Likes balance: " + (balance ?? "loading")}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.75 5.57 6.15.9-4.45 4.34 1.05 6.13L12 17.05l-5.5 2.89 1.05-6.13L3.1 9.47l6.15-.9L12 3Z" /></svg>
        <span className="super-likes-balance-label">Super Likes</span>
        <strong>{loading ? "…" : balance ?? "—"}</strong>
      </Link>
      <button className="super-likes-buy-placeholder" type="button" disabled aria-label="Buy Super Likes — coming soon" title="Purchases will be available soon">+</button>
    </div>
  );
}
