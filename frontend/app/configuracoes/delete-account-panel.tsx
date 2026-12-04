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
        throw new Error(`Não foi possível concluir a exclusão.${detail} Nenhum sucesso foi confirmado. Entre em contato com o suporte antes de tentar novamente.`);
      }

      // Clear the local session when possible, then force a full navigation.
      // A hard navigation ensures middleware/server components cannot reuse
      // stale client-side account state after the Auth user has been deleted.
      await supabase.auth.signOut().catch(() => undefined);
      window.location.replace("/login?account_deleted=1");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Não foi possível concluir a exclusão. Tente novamente mais tarde.");
      setBusy(false);
    }
  }

  return (
    <section className="account-delete-panel" aria-labelledby="delete-account-title">
      <span className="eyebrow">AÇÃO PERMANENTE</span>
      <h2 id="delete-account-title">Excluir minha conta</h2>
      <p>Essa ação remove seu acesso e os dados associados à sua conta, incluindo perfil e fotos. Alguns registros podem ser mantidos quando houver obrigação de segurança ou retenção legal, conforme as políticas aplicáveis.</p>
      <p className="account-delete-legal-links">Consulte também os <Link href="/termos">Termos de Uso</Link> e a <Link href="/privacidade">Política de Privacidade</Link>.</p>
      <p><strong>Essa operação não pode ser desfeita pelo aplicativo.</strong> Não use esta opção apenas para sair da conta.</p>
      <label htmlFor="delete-account-confirmation">Para confirmar, digite <strong>EXCLUIR</strong>.</label>
      <input
        id="delete-account-confirmation"
        type="text"
        autoComplete="off"
        value={confirmation}
        onChange={(event) => setConfirmation(event.target.value)}
        disabled={busy}
        placeholder="Digite EXCLUIR"
      />
      {errorMessage && <p className="account-delete-error" role="alert">{errorMessage}</p>}
      <button
        type="button"
        className="account-delete-button"
        onClick={() => void deleteAccount()}
        disabled={busy || confirmation.trim().toLocaleUpperCase("pt-BR") !== "EXCLUIR"}
      >
        {busy ? "Excluindo conta..." : "Excluir definitivamente"}
      </button>
      <p className="account-delete-note">A exclusão é processada no servidor pela função autenticada. Se ocorrer uma falha, a conta pode permanecer temporariamente bloqueada enquanto o problema é investigado.</p>
    </section>
  );
}
