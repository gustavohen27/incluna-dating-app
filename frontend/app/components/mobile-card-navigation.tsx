"use client";

import Link from "next/link";
import { useState } from "react";

export default function MobileCardNavigation({ showHeader = true }: { showHeader?: boolean }) {
  const [panel, setPanel] = useState<"pages" | "filters" | null>(null);
  return (
    <div className={"mobile-discovery-controls" + (panel ? " mobile-panel-open mobile-panel-" + panel : "")}>
      {showHeader && panel === null ? (
        <>
          <button type="button" aria-label="Open pages" onClick={() => setPanel("pages")}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10m-7 6h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
          </button>
          <span className="mobile-incluna-mark"><span className="brand-mark"><img src="/incluna-logo.svg" alt="" /></span></span>
          <button type="button" aria-label="Open filters" onClick={() => setPanel("filters")}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10m-7 6h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg></button>
        </>
      ) : showHeader ? (
        <div className="mobile-panel-heading">
          <strong>{panel === "pages" ? "Pages" : "Filters"}</strong>
          <button type="button" aria-label="Close menu" onClick={() => setPanel(null)}>×</button>
        </div>
      )}
      {showHeader && panel === "pages" && (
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
      {showHeader && panel === "filters" && <p className="mobile-filter-panel-hint">Use the filters in the page panel to refine your discovery.</p>}
      <nav className="mobile-bottom-nav" aria-label="Quick navigation">
        <Link href="/apoie" aria-label="Support" title="Support"><span aria-hidden="true">♡</span></Link>
        <Link href="/chat" aria-label="Messages" title="Messages"><span aria-hidden="true">✉</span></Link>
        <Link href="/perfil" aria-label="Profile" title="Profile"><span aria-hidden="true">♙</span></Link>
        <Link href="/configuracoes" aria-label="Account settings" title="Account settings"><span aria-hidden="true">⚙</span></Link>
      </nav>
    </div>
  );
}
