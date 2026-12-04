"use client";

import Link from "next/link";

export function DonationNavLink() {
  return <Link className="donations-link" href="/apoie">Apoiar <span aria-hidden="true">♡</span></Link>;
}
