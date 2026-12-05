"use client";

import Link from "next/link";

export function DonationNavLink() {
  return <Link className="donations-link" href="/apoie">Support <span aria-hidden="true">♡</span></Link>;
}
