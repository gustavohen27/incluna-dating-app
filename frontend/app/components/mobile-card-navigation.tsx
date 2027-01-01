"use client";

import Link from "next/link";

export default function MobileCardNavigation({ showHeader = true }: { showHeader?: boolean }) {
  return (
    <div className="mobile-discovery-controls">
      {showHeader && (
        <>
          <span aria-hidden="true" />
          <span className="mobile-incluna-mark"><span className="brand-mark"><img src="/incluna-logo.svg" alt="" /></span></span>
          <span aria-hidden="true" />
        </>
      )}
      <nav className="mobile-bottom-nav" aria-label="Quick navigation">
        <Link href="/apoie" aria-label="Support" title="Support"><span aria-hidden="true">♡</span></Link>
        <Link href="/chat" aria-label="Messages" title="Messages"><span aria-hidden="true">✉</span></Link>
        <Link href="/perfil" aria-label="Profile" title="Profile"><span aria-hidden="true">♙</span></Link>
        <Link href="/configuracoes" aria-label="Account settings" title="Account settings"><span aria-hidden="true">⚙</span></Link>
      </nav>
    </div>
  );
}
