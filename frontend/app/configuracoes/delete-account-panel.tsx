"use client";

import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export function DeleteAccountPanel() {
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  async function deleteAccount() {
    if (confirmation.trim().toLocaleUpperCase("pt-BR") !== "EXCLUIR" || busy) return;
    setBusy(true);
    setErrorMessage("");

    try {
      const supabase = createClient();
      const { data, error } = await supabase.functions.invoke("delete-account", {
        body: { confirmation: "excluir" },
      });

      if (error || data?.success !== true) {
        let detail = "";
        if (error && "context" in error && error.context instanceof Response) {
          try {
            const body = await error.context.clone().json() as { error?: string; stage?: string };
            detail = body.stage ? ` (etapa: ${body.stage})` : "";
          } catch {
            // Keep the user-facing message generic; diagnostics remain in server logs.
          }
        }
        throw new Error(`Could not complete account deletion.${detail} No successful deletion was confirmed. Contact support before trying again.`);
      }

      // Clear the local session when possible, then force a full navigation.
      // A hard navigation ensures middleware/server components cannot reuse
      // stale client-side account state after the Auth user has been deleted.
      await supabase.auth.signOut().catch(() => undefined);
      window.location.replace("/login?account_deleted=1");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not complete account deletion. Tente novamente mais tarde.");
      setBusy(false);
    }
  }

  return (
    <section className="account-delete-panel" aria-labelledby="delete-account-title">
      <span className="eyebrow">PERMANENT ACTION</span>
      <h2 id="delete-account-title">Delete my account</h2>
      <p>This action removes your access and the data associated with your account, including your profile and photos. Some records may be retained when required for safety or legal retention, in accordance with applicable policies.</p>
      <p className="account-delete-legal-links">Also review the <Link href="/termos">Terms of Use</Link> and the <Link href="/privacidade">Privacy Policy</Link>.</p>
      <p><strong>This action cannot be undone through the app.</strong> Do not use this option just to sign out.</p>
      <label htmlFor="delete-account-confirmation">To confirm, type <strong>EXCLUIR</strong>.</label>
      <input
        id="delete-account-confirmation"
        type="text"
        autoComplete="off"
        value={confirmation}
        onChange={(event) => setConfirmation(event.target.value)}
        disabled={busy}
        placeholder="Type EXCLUIR"
      />
      {errorMessage && <p className="account-delete-error" role="alert">{errorMessage}</p>}
      <button
        type="button"
        className="account-delete-button"
        onClick={() => void deleteAccount()}
        disabled={busy || confirmation.trim().toLocaleUpperCase("pt-BR") !== "EXCLUIR"}
      >
        {busy ? "Deleting account..." : "Delete permanently"}
      </button>
      <p className="account-delete-note">Deletion is processed on the server by the authenticated function. If an error occurs, the account may remain temporarily locked while the issue is investigated.</p>
    </section>
  );
}
