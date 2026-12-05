"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

type Props = { messageId: number };

const reasons = [
  ["spam", "Spam ou golpe"],
  ["harassment", "Assédio ou comportamento abusivo"],
  ["inappropriate_content", "Conteúdo impróprio"],
  ["fake_profile", "Perfil falso"],
  ["underage", "Suspeita de menor de idade"],
  ["other", "Outro motivo"],
] as const;

export function MessageReportButton({ messageId }: Props) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>("harassment");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const supabase = createClient();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setStatus("");
    try {
      const { error } = await supabase.rpc("submit_message_report", {
        p_message_id: messageId,
        p_reason: reason,
        p_details: details.trim() || null,
      });
      if (error) throw error;
      setOpen(false);
      setDetails("");
      setStatus("Denúncia enviada.");
    } catch (cause) {
      console.error("Message report failed", cause);
      setStatus("Não foi possível enviar a denúncia. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={"chat-message-report" + (open ? " is-open" : "")}>
      <button
        type="button"
        className="chat-message-report-trigger"
        aria-label="Denunciar mensagem"
        aria-expanded={open}
        onClick={() => { setOpen((value) => !value); setStatus(""); }}
      >⋮</button>
      {open && (
        <form className="chat-message-report-panel" onSubmit={(event) => void submit(event)}>
          <strong>Denunciar mensagem</strong>
          <label>Motivo
            <select value={reason} onChange={(event) => setReason(event.target.value)}>
              {reasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>Detalhes (opcional)
            <textarea value={details} maxLength={2000} rows={3} onChange={(event) => setDetails(event.target.value)} placeholder="Conte o que aconteceu..." />
          </label>
          <div className="chat-message-report-actions">
            <button type="button" disabled={busy} onClick={() => setOpen(false)}>Cancelar</button>
            <button type="submit" disabled={busy}>{busy ? "Enviando..." : "Enviar denúncia"}</button>
          </div>
        </form>
      )}
      {status && <span className="chat-message-report-status" role="status">{status}</span>}
    </div>
  );
}
