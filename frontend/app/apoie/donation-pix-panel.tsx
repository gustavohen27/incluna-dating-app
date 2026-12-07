"use client";

import { useState } from "react";

const BITCOIN_WALLET_ADDRESS = "3AnthcFBfv9yvJRXKbkFDL1H6isUe2E5Wq";

export function DonationPixPanel() {
  const [copied, setCopied] = useState(false);

  async function copyWalletAddress() {
    try {
      await navigator.clipboard.writeText(BITCOIN_WALLET_ADDRESS);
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

      <div className="donation-pix-key">
        <span>Crypto wallet — Bitcoin (BTC)</span>
        <strong>{BITCOIN_WALLET_ADDRESS}</strong>
        <button className="donation-copy-button" type="button" onClick={() => void copyWalletAddress()}>
          {copied ? "Address copied" : "Copy Bitcoin address"}
        </button>
      </div>

      <p className="donation-instructions">
        Send Bitcoin (BTC) only, using the Bitcoin network. Sending any other cryptocurrency
        or using another network will result in an incorrect transfer and may cause permanent
        loss of funds.
      </p>
      <small>Contributions are entirely voluntary.</small>
    </section>
  );
}
