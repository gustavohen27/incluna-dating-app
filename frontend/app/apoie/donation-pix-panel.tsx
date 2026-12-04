"use client";

import { useState } from "react";

export function DonationPixPanel({ pixKey, keyType, receiverName, city }: {
  pixKey: string;
  keyType: string;
  receiverName: string;
  city: string;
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
      <span className="eyebrow">CONTRIBUIÇÃO VOLUNTÁRIA</span>
      <h2>Apoie a Incluna</h2>
      <p>Se a Incluna faz sentido para você, sua contribuição ajuda a manter o projeto e financiar melhorias. Qualquer valor é bem-vindo e a doação não libera vantagens ou recursos extras.</p>
      {pixKey ? (
        <>
          <div className="donation-pix-details">
            {receiverName && <p><span>Recebedor</span><strong>{receiverName}</strong></p>}
            {city && <p><span>Cidade</span><strong>{city}</strong></p>}
            {keyType && <p><span>Tipo de chave</span><strong>{keyType}</strong></p>}
          </div>
          <div className="donation-amount-suggestions" aria-label="Valores sugeridos"><span>R$ 5</span><span>R$ 10</span><span>R$ 20</span><span>R$ 50</span></div>
          <div className="donation-pix-key">
            <span>Chave Pix</span>
            <strong>{pixKey}</strong>
          </div>
          <button className="donation-copy-button" type="button" onClick={() => void copyPixKey()}>
            {copied ? "Chave copiada" : "Copiar chave Pix"}
          </button>
          <p className="donation-instructions">No aplicativo do seu banco, escolha Pix, selecione pagamento por chave, cole a chave acima e informe o valor que deseja contribuir.</p>
        </>
      ) : (
        <div className="donation-pix-pending">
          <strong>Estamos preparando o recebimento por Pix.</strong>
          <p>A chave Pix será disponibilizada aqui assim que a configuração for concluída.</p>
        </div>
      )}
      <small>Contribuição espontânea. Antes de confirmar, confira o nome do recebedor exibido pelo seu banco.</small>
    </section>
  );
}
