"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function MobileFooter() {
  const pathname = usePathname();
  if (pathname === "/login" || pathname === "/register" || pathname === "/registro" || pathname === "/cadastro" || pathname.startsWith("/onboarding")) return null;
  return (
    <>
    <div className="mobile-bottom-nav-space" aria-hidden="true" />
    <nav className="mobile-bottom-nav" aria-label="Quick navigation">
      <Link href="/apoie" aria-label="Support" title="Support"><span aria-hidden="true">♡</span></Link>
      <Link href="/chat" aria-label="Messages" title="Messages"><span aria-hidden="true">✉</span></Link>
      <Link href="/perfil" aria-label="Profile" title="Profile"><span aria-hidden="true">♙</span></Link>
      <Link href="/configuracoes" aria-label="Account settings" title="Account settings"><span aria-hidden="true">⚙</span></Link>
    </nav>
    </>
  );
}
