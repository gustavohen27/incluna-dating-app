"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Props = {
  targetProfileId: number;
  ownProfileId: number | null;
  context: "discovery" | "incoming" | "match" | "sent-like" | "passed" | "profile" | "chat";
  onComplete?: (action: "unmatch" | "cancel-like" | "block" | "report") => void;
  disabled?: boolean;
};

const reportReasons = [
  ["spam", "Spam ou golpe"],
  ["harassment", "Assédio ou comportamento abusivo"],
  ["inappropriate_content", "Conteúdo impróprio"],
  ["fake_profile", "Perfil falso"],
  ["underage", "Suspeita de menor de idade"],
  ["other", "Outro motivo"],
] as const;

export function ProfileActionMenu({ targetProfileId, ownProfileId, context, onComplete, disabled = false }: Props) {
  const [open, setOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState<string>("spam");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const supabase = createClient();
  const canUnmatch = context === "match" || context === "chat";
  const canCancelLike = context === "sent-like";
  const canLikeOrPass = context === "discovery" || context === "incoming";
  const showReport = context !== "sent-like" || true;

  async function run(action: "unmatch" | "cancel-like" | "block" | "report") {
    if (!ownProfileId || busy || disabled) return;
    setBusy(true);
    setMessage("");
    try {
      if (action === "unmatch" || action === "cancel-like") {
        const { error } = await supabase.from("likes").delete()
          .eq("from_id", ownProfileId).eq("to_id", targetProfileId);
        if (error) throw error;
      } else if (action === "block") {
        const { error } = await supabase.from("blocks").insert({
          blocker_id: ownProfileId,
          blocked_id: targetProfileId,
        });
        if (error && error.code !== "23505") throw error;
      } else {
        const { error } = await supabase.rpc("submit_profile_report", {
          p_reported_profile_id: targetProfileId,
          p_reason: reason,
          p_details: details.trim() || null,
        });
        if (error) throw error;
      }
      setOpen(false);
      setReportOpen(false);
      setMessage(action === "report" ? "Denúncia enviada." : action === "block" ? "Perfil bloqueado." : action === "unmatch" ? "Match desfeito." : "Curtida cancelada.");
      onComplete?.(action);
    } catch (error) {
      console.error("Profile action failed", error);
      setMessage(action === "report" ? "Não foi possível enviar a denúncia." : "Não foi possível concluir esta ação. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="profile-action-menu-root">
      <button type="button" className="profile-action-menu-trigger" aria-label="Mais ações" aria-expanded={open} disabled={disabled || busy} onClick={() => { setOpen((value) => !value); setReportOpen(false); }}>⋮</button>
      {open && (
        <div className="profile-action-menu-panel" role="menu">
          {canUnmatch && <button type="button" role="menuitem" disabled={busy} onClick={() => { if (window.confirm("Desfazer este Match? A conversa será encerrada para ambos, mas o histórico será preservado no servidor.")) void run("unmatch"); }}>Desfazer Match</button>}
          {canCancelLike && <button type="button" role="menuitem" disabled={busy} onClick={() => { if (window.confirm("Cancelar sua curtida neste perfil? Se houver Match, ele também será encerrado.")) void run("cancel-like"); }}>Cancelar curtida</button>}
          {canLikeOrPass && <button type="button" role="menuitem" disabled={busy} onClick={() => setMessage("Use os botões Curtir e Passar do cartão.")}>Curtir / Passar pelo cartão</button>}
          <button type="button" role="menuitem" disabled={busy} onClick={() => { if (window.confirm("Bloquear este perfil? A conexão e a conversa serão encerradas para ambos.")) void run("block"); }}>Bloquear</button>
          <button type="button" role="menuitem" disabled={busy} onClick={() => setReportOpen((value) => !value)}>Denunciar</button>
          {reportOpen && (
            <form className="profile-action-report-form" onSubmit={(event) => { event.preventDefault(); void run("report"); }}>
              <label>Motivo
                <select value={reason} onChange={(event) => setReason(event.target.value)}>
                  {reportReasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label>Detalhes (opcional)
                <textarea value={details} maxLength={2000} rows={3} onChange={(event) => setDetails(event.target.value)} placeholder="Conte o que aconteceu..." />
              </label>
              <button type="submit" disabled={busy}>{busy ? "Enviando..." : "Enviar denúncia"}</button>
            </form>
          )}
          {message && <p role="status">{message}</p>}
        </div>
      )}
      {message && !open && <span className="profile-action-menu-status" role="status">{message}</span>}
    </div>
  );
}
