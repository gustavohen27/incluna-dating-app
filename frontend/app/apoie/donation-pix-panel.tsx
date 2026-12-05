"use client";

import { useState } from "react";

export function DonationPixPanel({ pixKey, receiverName, city, wisePaymentUrl }: {
  pixKey: string;
  receiverName: string;
  city: string;
  wisePaymentUrl: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copyPixKey() {
    if (!pixKey) return;
    try {
      await navigator.clipboard.writeText(pixKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="donation-pix-panel">
      <span className="eyebrow">VOLUNTARY SUPPORT</span>
      <h2>Support my work</h2>
      <p>If you enjoy what I do and would like to support me, you can contribute any amount voluntarily.</p>
      {pixKey ? (
        <>
          {(receiverName || city) && (
            <div className="donation-pix-details">
              {receiverName && <p><span>Recipient</span><strong>{receiverName}</strong></p>}
              {city && <p><span>City</span><strong>{city}</strong></p>}
            </div>
          )}
          <div className="donation-pix-key">
            <span>Pix key</span>
            <strong>{pixKey}</strong>
          </div>
          <button className="donation-copy-button" type="button" onClick={() => void copyPixKey()}>
            {copied ? "Key copied" : "Copy Pix key"}
          </button>
          <p className="donation-instructions">In your banking app, choose Pix, select payment by key, paste the key above, and enter the amount you would like to contribute.</p>
        </>
      ) : (
        <div className="donation-pix-pending">
          <strong>We are preparing to receive Pix payments.</strong>
          <p>The Pix key will be available here once setup is complete.</p>
        </div>
      )}
      <div className="donation-pix-pending donation-international-support">
        <strong>Supporting from another country?</strong>
        <p>You can also contribute internationally through Wise.</p>
        <a
          className="donation-copy-button donation-wise-button"
          href={wisePaymentUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Contribute with Wise
        </a>
      </div>
      <small>Voluntary contribution. Before confirming, check the recipient name shown by your bank.</small>
    </section>
  );
}
