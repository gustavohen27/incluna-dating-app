"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

type DirectMessageModalProps = {
  profileId: number;
  profileName: string;
  onClose: () => void;
  onSent: () => void;
};

function validateMessage(value: string): string {
  const body = value.trim();
  if (!body) return "Write a message before sending.";
  if (body.length > 4000) return "Messages can contain up to 4,000 characters.";
  if (new TextEncoder().encode(body).byteLength > 16000) return "This message is too large.";
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(body)) return "This message contains unsupported characters.";

  const links = body.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  if (links.length > 3) return "Send no more than three links per message.";
  for (const rawLink of links) {
    const normalized = rawLink.replace(/[.,!?;:)}\]]+$/g, "");
    try {
      const url = new URL(normalized);
      if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || !url.hostname) {
        return "Use valid HTTP or HTTPS links without login credentials.";
      }
    } catch {
      return "One of the links is not valid. Use a complete HTTP or HTTPS address.";
    }
  }
  return "";
}

export function DirectMessageModal({ profileId, profileName, onClose, onSent }: DirectMessageModalProps) {
  const supabase = useMemo(() => createClient(), []);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const validationError = validateMessage(draft);
  const disabled = Boolean(validationError) || sending;

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !sending) onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose, sending]);

  async function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    const validation = validateMessage(draft);
    if (validation || sending) {
      setError(validation);
      return;
    }
    setSending(true);
    setError("");
    try {
      const { error: requestError } = await supabase.rpc("create_message_request", {
        p_target_profile_id: profileId,
        p_body: body,
      });
      if (requestError) throw requestError;
      onSent();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setError(
        message.includes("message_rate_limited")
          ? "You are sending messages too quickly. Wait before trying again."
          : message.includes("too_many_message_links")
            ? "Send no more than three links per message."
            : message.includes("unsupported_message_link") || message.includes("invalid_message_link")
              ? "One of the links is not allowed. Use valid HTTP or HTTPS addresses without login credentials."
              : message || "Could not send this message request. Please try again."
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="direct-message-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !sending) onClose();
    }}>
      <section className="direct-message-modal" role="dialog" aria-modal="true" aria-labelledby="direct-message-title">
        <button className="direct-message-close" type="button" onClick={onClose} disabled={sending} aria-label="Close message window">×</button>
        <span className="direct-message-icon" aria-hidden="true">✉</span>
        <p className="direct-message-eyebrow">NEW MESSAGE REQUEST</p>
        <h2 id="direct-message-title">Start a conversation with {profileName}.</h2>
        <p className="direct-message-description">Your message will arrive as a request. {profileName} can accept it before a chat is created.</p>
        <form className="direct-message-form" onSubmit={(event) => void submitMessage(event)}>
          <label htmlFor="direct-message-draft">Your first message</label>
          <textarea
            id="direct-message-draft"
            value={draft}
            onChange={(event) => { setDraft(event.target.value); setError(""); }}
            placeholder="Write something thoughtful…"
            rows={4}
            maxLength={4000}
            autoFocus
          />
          <div className="direct-message-meta">
            <span>Up to 4,000 characters · Text only</span>
            <span>{draft.trim().length}/4000</span>
          </div>
          {(error || (draft.length > 0 && validationError)) && <p className="direct-message-error" role="alert">{error || validationError}</p>}
          <p className="direct-message-safety">You can send up to three valid HTTP(S) links. Never share passwords or sensitive information.</p>
          <div className="direct-message-actions">
            <button type="button" className="direct-message-cancel" onClick={onClose} disabled={sending}>Cancel</button>
            <button type="submit" className="direct-message-submit" disabled={disabled}>{sending ? "Sending…" : "Send message"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
