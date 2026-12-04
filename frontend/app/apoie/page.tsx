import Link from "next/link";
import { DonationPixPanel } from "./donation-pix-panel";

export const metadata = {
  title: "Apoie a Incluna",
  description: "Ajude a manter e desenvolver a Incluna.",
  robots: { index: false, follow: false },
};

export default function SupportPage() {
  return (
    <main className="auth-page donation-page">
      <section className="auth-card auth-card-wide donation-card">
        <header className="donation-page-header">
          <Link className="auth-brand" href="/"><img src="/incluna-logo.svg" alt="" /><span>Incluna</span></Link>
          <Link className="profile-back" href="/" aria-label="Voltar à descoberta">←</Link>
        </header>
        <DonationPixPanel
          pixKey={process.env.PIX_KEY?.trim() ?? ""}
          keyType={process.env.PIX_KEY_TYPE?.trim() ?? ""}
          receiverName={process.env.PIX_RECEIVER_NAME?.trim() ?? ""}
          city={process.env.PIX_RECEIVER_CITY?.trim() ?? ""}
        />
      </section>
    </main>
  );
}
