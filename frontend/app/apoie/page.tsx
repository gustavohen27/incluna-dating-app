import Link from "next/link";
import { DonationPixPanel } from "./donation-pix-panel";

export const metadata = {
  title: "Support",
  description: "Voluntarily support the project creator.",
  robots: { index: false, follow: false },
};

export default function SupportPage() {
  return (
    <main className="auth-page donation-page">
      <section className="auth-card auth-card-wide donation-card">
        <header className="donation-page-header">
          <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /><span>Incluna</span></Link>
          <Link className="profile-back" href="/" aria-label="Back to Discover">←</Link>
        </header>
        <DonationPixPanel />
      </section>
    </main>
  );
}
