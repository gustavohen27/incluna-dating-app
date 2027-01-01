"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

type DirectMessageModalProps = {
  profileId: number;
  profileName: string;
  onClose: () => void;
  onSent: (kind: "request" | "message") => void;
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
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [checkingConnection, setCheckingConnection] = useState(true);
  const [connectionVerified, setConnectionVerified] = useState(false);
  const pendingSendRef = useRef<{ body: string; requestId: string } | null>(null);
  const validationError = validateMessage(draft);
  const disabled = Boolean(validationError) || sending || checkingConnection || !connectionVerified;

  useEffect(() => {
    let active = true;
    async function checkExistingMatch() {
      try {
        const { data, error: queryError } = await supabase.rpc("list_my_conversations");
        if (queryError) throw queryError;
        const match = (data ?? []).find((item: { other_profile_id?: unknown; conversation_id?: unknown }) =>
          item.other_profile_id === profileId && typeof item.conversation_id === "string"
        );
        if (active) {
          setConversationId(typeof match?.conversation_id === "string" ? match.conversation_id : null);
          setConnectionVerified(true);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not verify this connection.");
      } finally {
        if (active) setCheckingConnection(false);
      }
    }
    void checkExistingMatch();
    return () => { active = false; };
  }, [profileId, supabase]);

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
    if (validation || sending || checkingConnection) {
      setError(validation);
      return;
    }
    setSending(true);
    setError("");
    try {
      if (conversationId) {
        const requestId = pendingSendRef.current?.body === body
          ? pendingSendRef.current.requestId
          : window.crypto.randomUUID();
        pendingSendRef.current = { body, requestId };
        const { error: sendError } = await supabase.rpc("send_message", {
          p_conversation_id: conversationId,
          p_body: body,
          p_client_request_id: requestId,
        });
        if (sendError) throw sendError;
        pendingSendRef.current = null;
        onSent("message");
      } else {
        const { error: requestError } = await supabase.rpc("create_message_request", {
          p_target_profile_id: profileId,
          p_body: body,
        });
        if (requestError) throw requestError;
        onSent("request");
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setError(
        message.includes("message_rate_limited")
          ? "You are sending messages too quickly. Wait before trying again."
          : message.includes("too_many_message_links")
            ? "Send no more than three links per message."
            : message.includes("unsupported_message_link") || message.includes("invalid_message_link")
              ? "One of the links is not allowed. Use valid HTTP or HTTPS addresses without login credentials."
              : message.includes("conversation_not_available")
            ? "This conversation is no longer available. Please refresh and try again."
            : message || "Could not send this message. Please try again."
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
        <p className="direct-message-description">{checkingConnection ? "Checking your connection…" : conversationId ? "You already have a Match. Your message will be delivered directly in your conversation." : `Your message will arrive as a request. ${profileName} can accept it before a chat is created.`}</p>
        <form className="direct-message-form" onSubmit={(event) => void submitMessage(event)}>
          <label htmlFor="direct-message-draft">Your first message</label>
          <textarea
            id="direct-message-draft"
            value={draft}
            onChange={(event) => { setDraft(event.target.value); setError(""); if (pendingSendRef.current?.body !== event.target.value.trim()) pendingSendRef.current = null; }}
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
            <button type="submit" className="direct-message-submit" disabled={disabled}>{checkingConnection ? "Checking…" : sending ? "Sending…" : "Send message"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
