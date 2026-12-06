"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";

type Props = { messageId: number };

const reasons = [
  ["spam", "Spam or scam"],
  ["harassment", "Harassment or abusive behavior"],
  ["inappropriate_content", "Inappropriate content"],
  ["fake_profile", "Fake profile"],
  ["underage", "Suspected underage user"],
  ["other", "Other"],
] as const;

export function MessageReportButton({ messageId }: Props) {
  const [open, setOpen] = useState(false);
  const [panelPosition, setPanelPosition] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function handleOtherReport(event: Event) {
      const detail = (event as CustomEvent<number>).detail;
      if (detail !== messageId) setOpen(false);
    }
    window.addEventListener("incluna:message-report-open", handleOtherReport);
    return () => window.removeEventListener("incluna:message-report-open", handleOtherReport);
  }, [messageId]);

  function togglePanel() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const width = Math.min(280, window.innerWidth - 32);
      setPanelPosition({
        top: Math.max(16, Math.min(rect.bottom + 8, window.innerHeight - 360)),
        left: Math.max(16, Math.min(rect.left, window.innerWidth - width - 16)),
      });
    }
    window.dispatchEvent(new CustomEvent("incluna:message-report-open", { detail: messageId }));
    setOpen(true);
  }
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
      setStatus("Report submitted.");
    } catch (cause) {
      console.error("Message report failed", cause);
      setStatus("Could not submit the report. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={"chat-message-report" + (open ? " is-open" : "")}>
      <button
        type="button"
        ref={triggerRef}
        className="chat-message-report-trigger"
        aria-label="Open report form"
        aria-expanded={open}
        onClick={() => { togglePanel(); setStatus(""); }}
      >Report message</button>
      {open && typeof document !== "undefined" && createPortal(
        <form className="chat-message-report-panel" style={{ top: panelPosition.top, left: panelPosition.left }} onSubmit={(event) => void submit(event)}>
          <strong>Report message</strong>
          <label>Reason
            <select value={reason} onChange={(event) => setReason(event.target.value)}>
              {reasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>Details (optional)
            <textarea value={details} maxLength={2000} rows={3} onChange={(event) => setDetails(event.target.value)} placeholder="Tell us what happened..." />
          </label>
          <div className="chat-message-report-actions">
            <button type="button" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" disabled={busy}>{busy ? "Sending..." : "Submit report"}</button>
          </div>
        </form>,
        document.body,
      )}
      {status && <span className="chat-message-report-status" role="status">{status}</span>}
    </div>
  );
}
