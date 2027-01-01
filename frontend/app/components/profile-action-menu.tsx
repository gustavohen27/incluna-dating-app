"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";

type Props = {
  targetProfileId: number;
  ownProfileId: number | null;
  context: "discovery" | "incoming" | "match" | "sent-like" | "passed" | "profile" | "chat" | "chat-request";
  onComplete?: (action: "unmatch" | "cancel-like" | "block" | "report") => void;
  disabled?: boolean;
};

const reportReasons = [
  ["spam", "Spam or scam"],
  ["harassment", "Harassment or abusive behavior"],
  ["inappropriate_content", "Inappropriate content"],
  ["fake_profile", "Fake profile"],
  ["underage", "Suspected underage user"],
  ["other", "Other"],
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
      setMessage(action === "report" ? "Report submitted." : action === "block" ? "Profile blocked." : action === "unmatch" ? "Match removed." : "Like canceled.");
      if (action !== "report") window.dispatchEvent(new Event("incluna:interactions-changed"));
      onComplete?.(action);
    } catch (error) {
      console.error("Profile action failed", error);
      setMessage(action === "report" ? "Could not submit the report." : "Could not complete this action. Please try again.");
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
        aria-label="More actions"
        aria-expanded={open}
        disabled={disabled || busy}
        onClick={() => {
          setPanelPosition(null);
          setOpen((value) => !value);
          setReportOpen(false);
        }}
      >⋮</button>
      {open && typeof document !== "undefined" && createPortal(
        <>
          <button
            type="button"
            className="profile-action-menu-backdrop"
            aria-label="Close actions"
            onClick={() => { setOpen(false); setReportOpen(false); }}
          />
          <div
            ref={panelRef}
            className="profile-action-menu-panel profile-action-menu-portal"
            role="menu"
            style={panelPosition ? { top: panelPosition.top, right: panelPosition.right } : { top: 80, right: 12 }}
          >
            {canUnmatch && <button type="button" role="menuitem" disabled={busy} onClick={() => { if (window.confirm("Remove this Match? The conversation will end for both people, but the history will be preserved on the server.")) void run("unmatch"); }}>Remove Match</button>}
            {canCancelLike && <button type="button" role="menuitem" disabled={busy} onClick={() => { if (window.confirm("Cancel your like for this profile? If there is a Match, it will also end.")) void run("cancel-like"); }}>Cancel like</button>}
            <button type="button" role="menuitem" disabled={busy} onClick={() => { if (window.confirm("Block this profile? The connection and conversation will end for both people.")) void run("block"); }}>Block</button>
            <button type="button" role="menuitem" disabled={busy} onClick={() => setReportOpen((value) => !value)}>Report</button>
            {reportOpen && (
              <form className="profile-action-report-form" onSubmit={(event) => { event.preventDefault(); void run("report"); }}>
                <label>Reason
                  <select value={reason} onChange={(event) => setReason(event.target.value)}>
                    {reportReasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label>Details (optional)
                  <textarea value={details} maxLength={2000} rows={3} onChange={(event) => setDetails(event.target.value)} placeholder="Tell us what happened..." />
                </label>
                <button type="submit" disabled={busy}>{busy ? "Sending..." : "Submit report"}</button>
              </form>
            )}
            {message && <p role="status">{message}</p>}
            {(context === "chat" || context === "chat-request") && <Link className="profile-action-menu-visit-profile" role="menuitem" href={"/perfil/" + targetProfileId} onClick={() => setOpen(false)}>Visit Profile</Link>}
          </div>
        </>,
        document.body
      )}
      {message && !open && <span className="profile-action-menu-status" role="status">{message}</span>}
    </div>
  );
}
