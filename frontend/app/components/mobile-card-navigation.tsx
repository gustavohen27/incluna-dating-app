"use client";

import Link from "next/link";
import { useState } from "react";
import { signOut } from "@/app/auth/actions";

export default function MobileCardNavigation() {
  const [panel, setPanel] = useState<"pages" | "settings" | null>(null);
  return (
    <div className={"mobile-discovery-controls" + (panel ? " mobile-panel-open mobile-panel-" + panel : "")}>
      {panel === null ? (
        <>
          <button type="button" aria-label="Open pages" onClick={() => setPanel("pages")}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>
          </button>
          <span className="mobile-incluna-mark"><span className="brand-mark"><img src="/incluna-logo.svg" alt="" /></span></span>
          <button type="button" aria-label="Open menu" onClick={() => setPanel("settings")}>☰</button>
        </>
      ) : (
        <div className="mobile-panel-heading">
          <strong>{panel === "pages" ? "Pages" : "Menu"}</strong>
          <button type="button" aria-label="Close menu" onClick={() => setPanel(null)}>×</button>
        </div>
      )}
      {panel === "pages" && (
        <nav className="mobile-card-menu" aria-label="Pages" onClick={(event) => { if (event.target === event.currentTarget) setPanel(null); }}>
          <Link href="/">◈ Discover</Link>
          <Link href="/recomendacoes">✧ Recommendations</Link>
          <Link href="/perfis-passados">↶ Passed profiles</Link>
          <Link href="/matches">♡ Matches</Link>
          <Link href="/curtidas-recebidas">↙ People Who Like You</Link>
          <Link href="/curtidas-enviadas">↗ Likes sent</Link>
          <Link href="/super-likes">★ Super Likes</Link>
          <Link href="/pessoas-bloqueadas">⊘ Blocked people</Link>
        </nav>
      )}
      {panel === "settings" && (
        <nav className="mobile-card-menu" aria-label="Menu" onClick={(event) => { if (event.target === event.currentTarget) setPanel(null); }}>
          <Link href="/chat">✉ Messages</Link>
          <Link href="/perfil">↗ Profile</Link>
          <Link href="/configuracoes">⚙ Account settings</Link>
          <Link className="mobile-donation-link" href="/apoie">♡ Apoiar</Link>
          <form action={signOut} className="mobile-signout-form"><button type="submit">↪ Sign out</button></form>
        </nav>
      )}
    </div>
  );
}
