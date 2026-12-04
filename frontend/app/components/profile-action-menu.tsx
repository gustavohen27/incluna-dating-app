"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  const [panelPosition, setPanelPosition] = useState<{ top: number; right: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const supabase = createClient();
  const canUnmatch = context === "match" || context === "chat";
  const canCancelLike = context === "sent-like";

  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const panelHeight = panelRef.current?.getBoundingClientRect().height ?? 300;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top = spaceBelow < Math.min(panelHeight, 300) && rect.top > panelHeight
        ? Math.max(12, rect.top - Math.min(panelHeight, 300) - 6)
        : Math.min(window.innerHeight - 80, rect.bottom + 6);
      setPanelPosition({ top, right: Math.max(12, window.innerWidth - rect.right) });
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !panelRef.current?.contains(target)) {
        setOpen(false);
        setReportOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setReportOpen(false);
      }
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, reportOpen]);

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
        const { error } = await supabase.rpc("block_profile", {
          p_target_profile_id: targetProfileId,
        });
        if (error) throw error;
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
      if (action !== "report") window.dispatchEvent(new Event("incluna:interactions-changed"));
      onComplete?.(action);
    } catch (error) {
      console.error("Profile action failed", error);
      setMessage(action === "report" ? "Não foi possível enviar a denúncia." : "Não foi possível concluir esta ação. Tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="profile-action-menu-root" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="profile-action-menu-trigger"
        aria-label="Mais ações"
        aria-expanded={open}
        disabled={disabled || busy}
        onClick={() => {
          setPanelPosition(null);
          setOpen((value) => !value);
          setReportOpen(false);
        }}
      >⋮</button>
      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          className="profile-action-menu-panel profile-action-menu-portal"
          role="menu"
          style={panelPosition ? { top: panelPosition.top, right: panelPosition.right } : { top: 80, right: 12 }}
        >
          {canUnmatch && <button type="button" role="menuitem" disabled={busy} onClick={() => { if (window.confirm("Desfazer este Match? A conversa será encerrada para ambos, mas o histórico será preservado no servidor.")) void run("unmatch"); }}>Desfazer Match</button>}
          {canCancelLike && <button type="button" role="menuitem" disabled={busy} onClick={() => { if (window.confirm("Cancelar sua curtida neste perfil? Se houver Match, ele também será encerrado.")) void run("cancel-like"); }}>Cancelar curtida</button>}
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
        </div>,
        document.body
      )}
      {message && !open && <span className="profile-action-menu-status" role="status">{message}</span>}
    </div>
  );
}
