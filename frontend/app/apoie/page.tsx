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
        <DonationPixPanel
          pixKey="d3fc9d4e-3c14-4d4d-98d8-3194aae0ca50"
          keyType="Random key"
          receiverName={process.env.PIX_RECEIVER_NAME?.trim() ?? ""}
          city={process.env.PIX_RECEIVER_CITY?.trim() ?? ""}
          wisePaymentUrl="https://wise.com/pay/me/gustavoh3495"
        />
      </section>
    </main>
  );
}
