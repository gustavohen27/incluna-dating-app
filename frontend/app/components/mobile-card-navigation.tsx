"use client";

import Link from "next/link";
import { useState } from "react";

export default function MobileCardNavigation() {
  const [pagesOpen, setPagesOpen] = useState(false);
  return (
    <div className={"mobile-discovery-controls" + (pagesOpen ? " mobile-panel-open mobile-panel-pages" : "")}>
      {!pagesOpen ? (
        <>
          <button type="button" aria-label="Open pages" aria-expanded={false} onClick={() => setPagesOpen(true)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.7" /></svg>
          </button>
          <span className="mobile-incluna-mark"><span className="brand-mark"><img src="/incluna-logo.svg" alt="" /></span></span>
          <Link className="mobile-filter-header-link" href="/?mobileFilters=1" aria-label="Filters" title="Filters">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10m-7 6h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </Link>
        </>
      ) : (
        <div className="mobile-panel-heading">
          <strong>Pages</strong>
          <button type="button" aria-label="Close pages menu" onClick={() => setPagesOpen(false)}>×</button>
        </div>
      )}
      {pagesOpen && (
        <nav className="mobile-card-menu" aria-label="Pages">
          <Link href="/">◈ Discover</Link>
          <Link href="/recomendacoes">✧ Recommendations</Link>
          <Link href="/perfis-passados">↶ Passed profiles</Link>
          <Link href="/matches">♡ Matches</Link>
          <Link href="/curtidas-recebidas">↙ People Who Like You</Link>
          <Link href="/curtidas-enviadas">↗ Likes sent</Link>
          <Link href="/super-likes">★ Super Likes</Link>
          <Link href="/pessoas-bloqueadas">⊘ Blocked people</Link>
          <div className="mobile-card-menu-section-label">Quick access</div>
          <Link href="/apoie">♡ Support</Link>
          <Link href="/chat">✉ Messages</Link>
          <Link href="/perfil">♙ Profile</Link>
          <Link href="/configuracoes">⚙ Account Settings</Link>
        </nav>
      )}
    </div>
  );
}
