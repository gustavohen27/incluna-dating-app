"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactElement } from "react";
import { createClient } from "@/lib/supabase/client";
import { DonationNavLink } from "@/app/components/donation-nav-link";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";
import { MessageReportButton } from "./message-report-button";

type ChatConversation = {
  conversation_id: string;
  other_profile_id: number;
  other_public_data: Record<string, unknown>;
  last_message_text: string | null;
  last_message_at: string;
  unread_count: number;
};

type ChatMessage = {
  id: number;
  conversation_id: string;
  sender_profile_id: number;
  body: string;
  created_at: string;
};

function displayName(conversation: ChatConversation) {
  const name = conversation.other_public_data?.Name;
  return typeof name === "string" && name.trim() ? name.trim() : "Perfil";
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase("pt-BR") ?? "").join("") || "I";
}

function formatTime(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function messageTime(value: string) {
  return new Date(value).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

function readBroadcastMessage(value: unknown): ChatMessage | null {
  if (!value || typeof value !== "object") return null;
  const event = value as {
    payload?: { record?: unknown; new?: unknown };
    record?: unknown;
    new?: unknown;
  };
  const candidate = event.payload?.record ?? event.payload?.new ?? event.record ?? event.new;
  if (!candidate || typeof candidate !== "object") return null;
  const message = candidate as Partial<ChatMessage>;
  const id = typeof message.id === "string" || typeof message.id === "number"
    ? Number(message.id)
    : Number.NaN;
  const body = message.body;
  const createdAt = message.created_at;

  // Treat Realtime payloads as untrusted input even though the server is the
  // intended publisher. Reject malformed or oversized events before state/DOM.
  if (
    !Number.isSafeInteger(id) || id <= 0 ||
    typeof message.conversation_id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(message.conversation_id) ||
    typeof message.sender_profile_id !== "number" ||
    !Number.isSafeInteger(message.sender_profile_id) || message.sender_profile_id <= 0 ||
    typeof body !== "string" || !body.trim() ||
    body.length > 4000 || new TextEncoder().encode(body).byteLength > 16000 ||
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(body) ||
    typeof createdAt !== "string" || !Number.isFinite(Date.parse(createdAt))
  ) return null;

  return {
    id,
    conversation_id: message.conversation_id,
    sender_profile_id: message.sender_profile_id,
    body,
    created_at: createdAt,
  };
}

function renderMessageBody(body: string) {
  // Stop a match when another HTTP(S) scheme begins, even if the sender
  // pasted URLs without spaces or line breaks between them.
  const pattern = /https?:\/\/(?:(?!https?:\/\/)[^\s<>"'])+/gi;
  const nodes: Array<string | ReactElement> = [];
  let cursor = 0;
  let index = 0;
  let previousWasLink = false;

  for (const match of body.matchAll(pattern)) {
    const raw = match[0];
    const start = match.index ?? 0;
    const trimmed = raw.replace(/[.,!?;:)}\]]+$/g, "");
    if (!trimmed) continue;
    let safeUrl: URL | null = null;
    try {
      const parsed = new URL(trimmed);
      if (
        (parsed.protocol === "https:" || parsed.protocol === "http:") &&
        !parsed.username && !parsed.password &&
        parsed.hostname.includes(".") &&
        !parsed.hostname.startsWith(".") &&
        !parsed.hostname.endsWith(".")
      ) safeUrl = parsed;
    } catch {
      safeUrl = null;
    }
    nodes.push(body.slice(cursor, start));
    if (safeUrl) {
      // Add a visible separator for adjacent URLs so they never look like
      // one long, misleading address in the conversation.
      if (previousWasLink && start === cursor) nodes.push(" ");
      nodes.push(
        <a
          key={"message-link-" + index}
          href={safeUrl.href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          referrerPolicy="no-referrer"
        >{trimmed}</a>
      );
      index += 1;
    } else {
      nodes.push(trimmed);
    }
    const suffix = raw.slice(trimmed.length);
    if (suffix) nodes.push(suffix);
    previousWasLink = safeUrl !== null;
    cursor = start + raw.length;
  }

  nodes.push(body.slice(cursor));
  return nodes;
}
function mergeMessages(...groups: ChatMessage[][]): ChatMessage[] {
  const unique = new Map<number, ChatMessage>();
  for (const group of groups) {
    for (const message of group) unique.set(message.id, message);
  }
  return [...unique.values()].sort((a, b) => {
    const timeDifference = Date.parse(a.created_at) - Date.parse(b.created_at);
    return timeDifference || a.id - b.id;
  });
}

export function ChatView() {
  const supabase = useMemo(() => createClient(), []);
  const [profileId, setProfileId] = useState<number | null>(null);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [error, setError] = useState("");
  const [mobileConversationOpen, setMobileConversationOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const loadingOlderRef = useRef(false);
  const olderScrollPositionRef = useRef<{ height: number; top: number } | null>(null);
  const skipNextAutoScrollRef = useRef(false);
  const selectedIdRef = useRef<string | null>(null);
  const requestedProfileIdRef = useRef<number | null>(null);
  const restoringScrollRef = useRef(false);
  const restoredConversationRef = useRef<string | null>(null);
  const messagesRef = useRef<ChatMessage[]>(messages);
  const pendingSendRef = useRef<{ conversationId: string; body: string; requestId: string } | null>(null);
  const messagesConversationIdRef = useRef<string | null>(null);
  const hasMoreRef = useRef(hasMore);
  const isNearBottomRef = useRef(true);
  const shouldAutoScrollRef = useRef(false);
  messagesRef.current = messages;
  hasMoreRef.current = hasMore;
  selectedIdRef.current = selectedId;

  const selectedConversation = conversations.find((item) => item.conversation_id === selectedId) ?? null;

  const loadConversations = useCallback(async () => {
    const { data, error: queryError } = await supabase.rpc("list_my_conversations");
    if (queryError) throw queryError;
    const rows = (data ?? []) as ChatConversation[];
    setConversations(rows);
    const requestedProfileId = requestedProfileIdRef.current;
    const requestedConversation = requestedProfileId === null ? null : rows.find((row) => row.other_profile_id === requestedProfileId);
    if (requestedConversation) setMobileConversationOpen(true);
    setSelectedId((current) => requestedConversation?.conversation_id ?? (current && rows.some((row) => row.conversation_id === current)
      ? current
      : rows[0]?.conversation_id ?? null));
    if (!rows.length) {
      setMessages([]);
      setSelectedId(null);
      setMobileConversationOpen(false);
    }
    return rows;
  }, [supabase]);

  const loadMessages = useCallback(async (conversationId: string, before?: { createdAt: string; id: number }) => {
    const { data, error: queryError } = await supabase.rpc("list_conversation_messages", {
      p_conversation_id: conversationId,
      p_before_created_at: before?.createdAt ?? null,
      p_before_id: before?.id ?? null,
      p_limit: 50,
    });
    if (queryError) throw queryError;
    const rows = ((data ?? []) as ChatMessage[]).reverse();
    // A slower request from a previously selected conversation must not alter
    // the current conversation's messages, pagination state, or identity ref.
    if (selectedIdRef.current !== conversationId) return rows;

    if (before) {
      setMessages((current) => {
        if (messagesConversationIdRef.current !== conversationId) return rows;
        return mergeMessages(current, rows);
      });
    } else {
      const sameConversation = messagesConversationIdRef.current === conversationId;
      messagesConversationIdRef.current = conversationId;
      setMessages((current) => {
        // Keep messages already loaded from older pages and merge any realtime
        // events that arrived while this server refresh was in flight.
        return sameConversation ? mergeMessages(current, rows) : rows;
      });
    }
    setHasMore(rows.length === 50);
    return rows;
  }, [supabase]);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const requestedProfileId = Number(new URLSearchParams(window.location.search).get("profileId"));
        requestedProfileIdRef.current = Number.isSafeInteger(requestedProfileId) && requestedProfileId > 0 ? requestedProfileId : null;
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError || !authData.user) {
          window.location.assign("/login?next=/chat");
          return;
        }
        const { data: profile, error: profileError } = await supabase
          .from("people")
          .select("id")
          .eq("user_id", authData.user.id)
          .maybeSingle();
        if (profileError || !profile) throw new Error("Não foi possível localizar seu perfil.");
        if (!active) return;
        setProfileId(Number(profile.id));
        await loadConversations();
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar o chat.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void initialize();
    return () => { active = false; };
  }, [loadConversations, supabase]);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const updateViewport = () => setIsMobile(media.matches);
    updateViewport();
    media.addEventListener("change", updateViewport);
    return () => media.removeEventListener("change", updateViewport);
  }, []);

  useEffect(() => {
    if (!selectedId || (isMobile && !mobileConversationOpen)) {
      setMessages([]);
      return;
    }
    let active = true;
    setLoadingMessages(true);
    setError("");
    void loadMessages(selectedId)
      .then(async () => {
        if (!active) return;
        const { error: readError } = await supabase.rpc("mark_conversation_read", {
          p_conversation_id: selectedId,
        });
        if (readError) throw readError;
        await loadConversations();
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar as mensagens.");
      })
      .finally(() => {
        if (active) setLoadingMessages(false);
      });
    return () => { active = false; };
  }, [selectedId, loadConversations, loadMessages, supabase, isMobile, mobileConversationOpen]);

  const refreshChatAfterRealtimeConnect = useCallback(async () => {
    const rows = await loadConversations();
    const currentId = selectedIdRef.current;
    const conversationId = currentId && rows.some((row) => row.conversation_id === currentId)
      ? currentId
      : rows[0]?.conversation_id ?? null;

    if (!conversationId || (isMobile && !mobileConversationOpen)) return;

    const previousMessages = messagesConversationIdRef.current === conversationId ? messagesRef.current : [];
    const previousIds = new Set(previousMessages.map((message) => message.id));
    const refreshedMessages = await loadMessages(conversationId);
    const unseenIncoming = refreshedMessages.some((message) => !previousIds.has(message.id) && message.sender_profile_id !== profileId);
    if (unseenIncoming) {
      if (isNearBottomRef.current) shouldAutoScrollRef.current = true;
      else setHasNewMessages(true);
    }
    const { error: readError } = await supabase.rpc("mark_conversation_read", {
      p_conversation_id: conversationId,
    });
    if (readError) throw readError;
    await loadConversations();
  }, [loadConversations, loadMessages, supabase, isMobile, mobileConversationOpen, profileId]);

  useEffect(() => {
    if (profileId === null) return;
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    let retryAttempt = 0;
    let reconnecting = false;
    let connected = false;
    let authSubscription: { unsubscribe: () => void } | null = null;

    const handleInboxEvent = (payload: unknown) => {
      const eventName = (payload as { event?: string }).event;
      if (eventName === "conversation_started" || eventName === "conversation_ended") {
        void loadConversations();
        return;
      }
      if (eventName !== "message") return;
      const incoming = readBroadcastMessage(payload);
      if (!incoming) return;
      const openConversationId = selectedIdRef.current;
      if (incoming.conversation_id === openConversationId && (!isMobile || mobileConversationOpen)) {
        // Do not append an event to the previous conversation's array while
        // the newly selected conversation is still loading its first page.
        if (messagesConversationIdRef.current !== incoming.conversation_id) {
          void loadMessages(incoming.conversation_id).catch((cause) => {
            setError(cause instanceof Error ? cause.message : "Não foi possível sincronizar as mensagens.");
          });
          return;
        }
        const wasNearBottom = isNearBottomRef.current;
        shouldAutoScrollRef.current = wasNearBottom;
        if (!wasNearBottom && incoming.sender_profile_id !== profileId) setHasNewMessages(true);
        setMessages((current) => current.some((item) => item.id === incoming.id) ? current : [...current, incoming]);
        if (incoming.sender_profile_id !== profileId) {
          void supabase.rpc("mark_conversation_read", { p_conversation_id: incoming.conversation_id }).then(() => loadConversations());
          return;
        }
      }
      void loadConversations();
    };

    async function subscribe() {
      if (!active || reconnecting) return;
      reconnecting = true;
      try {
        // Realtime must receive the authenticated user's current access token.
        // Relying only on the publishable API key causes private-channel joins
        // to be rejected as Unauthorized.
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!sessionData.session?.access_token) {
          throw new Error("Sua sessão expirou. Entre novamente para continuar usando o chat.");
        }
        await supabase.realtime.setAuth(sessionData.session.access_token);
        if (!active) return;
        if (channel) {
          const previousChannel = channel;
          channel = null;
          await supabase.removeChannel(previousChannel);
        }
        if (!active) return;
        channel = supabase
          .channel("inbox:" + profileId, { config: { private: true } })
          .on("broadcast", { event: "message" }, handleInboxEvent)
          .on("broadcast", { event: "conversation_started" }, handleInboxEvent)
          .on("broadcast", { event: "conversation_ended" }, handleInboxEvent)
          .subscribe((status, channelError) => {
            if (!active) return;
            if (status === "SUBSCRIBED") {
              connected = true;
              retryAttempt = 0;
              if (retryTimer) clearTimeout(retryTimer);
              retryTimer = null;
              setError("");
              void refreshChatAfterRealtimeConnect().catch((cause) => {
                if (active) setError(cause instanceof Error ? cause.message : "Não foi possível sincronizar o chat.");
              });
              return;
            }
            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
              connected = false;
              // Supabase may provide a structured error object rather than
              // an Error instance. Serialize it so nested reason/code fields
              // are not lost as "[object Object]".
              let reason = "";
              if (channelError instanceof Error) {
                reason = channelError.message;
              } else if (channelError && typeof channelError === "object") {
                try {
                  reason = JSON.stringify(channelError);
                } catch {
                  reason = String(channelError);
                }
              } else {
                reason = String(channelError ?? "");
              }
              console.warn("[Incluna Realtime] channel subscription failed", {
                status,
                reason,
              });

              // Supabase classifies Unauthorized / malformed JWT as an
              // authentication failure, not a transient socket failure.
              // Retrying the same invalid token only creates a reconnect loop.
              if (/Unauthorized|MalformedJWT|JwtSignatureError/i.test(reason)) {
                if (retryTimer) clearTimeout(retryTimer);
                retryTimer = null;
                setError("O Supabase recusou a autenticação do chat em tempo real. Atualize a página; se o problema continuar, entre novamente na conta.");
                return;
              }

              if (/InvalidJWTExpiration|expired/i.test(reason)) {
                setError("A sessão do chat está sendo renovada…");
                void supabase.auth.refreshSession().then(async ({ data, error: refreshError }) => {
                  if (!active) return;
                  if (refreshError || !data.session?.access_token) {
                    setError("Sua sessão expirou. Entre novamente para continuar usando o chat.");
                    return;
                  }
                  await supabase.realtime.setAuth(data.session.access_token);
                  scheduleReconnect(true);
                }).catch(() => {
                  if (active) setError("Não foi possível renovar a sessão do chat. Entre novamente.");
                });
                return;
              }

              setError("A conexão em tempo real foi interrompida. Tentando restabelecer a conexão…");
              scheduleReconnect();
            }
          });
      } finally {
        reconnecting = false;
      }
    }

    function scheduleReconnect(immediate = false) {
      if (!active || retryTimer) return;
      const delay = immediate ? 0 : Math.min(1000 * 2 ** retryAttempt, 15000);
      retryAttempt += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void subscribe().catch((cause) => {
          if (active) {
            setError(cause instanceof Error ? cause.message : "Não foi possível reconectar ao chat em tempo real.");
            scheduleReconnect();
          }
        });
      }, delay);
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      const accessToken = session?.access_token;
      if (!accessToken || (event !== "TOKEN_REFRESHED" && event !== "SIGNED_IN" && event !== "INITIAL_SESSION")) return;
      // Defer until the auth callback releases its internal lock.
      queueMicrotask(() => {
        if (active) void supabase.realtime.setAuth(accessToken);
      });
    });
    authSubscription = authListener.subscription;

    const handleOnline = () => scheduleReconnect(true);
    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (!connected) scheduleReconnect(true);
      else void refreshChatAfterRealtimeConnect().catch(() => undefined);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("focus", handleVisibility);
    document.addEventListener("visibilitychange", handleVisibility);

    // Realtime is the fast path, but a silently stalled socket may never emit
    // CHANNEL_ERROR. Keep a low-frequency server sync as a safety net even
    // while the channel reports SUBSCRIBED.
    fallbackTimer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void refreshChatAfterRealtimeConnect()
        .then(() => {
          setError((current) => current === "A conexão em tempo real foi interrompida. Tentando restabelecer a conexão…" ? "" : current);
        })
        .catch(() => undefined);
    }, 10000);

    void subscribe().catch((cause) => {
      if (active) {
        setError(cause instanceof Error ? cause.message : "Não foi possível conectar ao chat em tempo real.");
        scheduleReconnect();
      }
    });

    return () => {
      active = false;
      connected = false;
      if (retryTimer) clearTimeout(retryTimer);
      if (fallbackTimer) clearInterval(fallbackTimer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("focus", handleVisibility);
      document.removeEventListener("visibilitychange", handleVisibility);
      authSubscription?.unsubscribe();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [profileId, supabase, loadConversations, loadMessages, isMobile, mobileConversationOpen, refreshChatAfterRealtimeConnect]);
  useLayoutEffect(() => {
    const container = messagesContainerRef.current;
    const previous = olderScrollPositionRef.current;
    if (!container || !previous) return;
    container.scrollTop = previous.top + (container.scrollHeight - previous.height);
    olderScrollPositionRef.current = null;
    skipNextAutoScrollRef.current = true;
  }, [messages.length]);

  useEffect(() => {
    if (loadingMessages || !selectedId || restoredConversationRef.current === selectedId) return;
    let cancelled = false;
    const storageKey = "incluna-chat-scroll:" + selectedId;

    const restorePosition = async () => {
      let saved: { messageId?: number; offset?: number } | null = null;
      try {
        const raw = window.sessionStorage.getItem(storageKey);
        if (raw) saved = JSON.parse(raw) as { messageId?: number; offset?: number };
      } catch {
        saved = null;
      }

      if (!saved || !Number.isSafeInteger(saved.messageId) || typeof saved.offset !== "number") {
        restoredConversationRef.current = selectedId;
        return;
      }

      restoringScrollRef.current = true;
      try {
        let found = messagesRef.current.some((message) => message.id === saved?.messageId);
        let cursorMessage = messagesRef.current[0];
        let pages = 0;

        // The saved reading point may be older than the newest 50 messages.
        // Fetch pages until its anchor is present, with no arbitrary history cap.
        while (!found && cursorMessage && hasMoreRef.current && pages < 1000 && !cancelled) {
          const olderRows = await loadMessages(selectedId, { createdAt: cursorMessage.created_at, id: cursorMessage.id });
          if (!olderRows.length) break;
          found = olderRows.some((message) => message.id === saved?.messageId);
          cursorMessage = olderRows[0];
          pages += 1;
          await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
          if (olderRows.length < 50) break;
        }

        if (cancelled) return;
        await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
        const container = messagesContainerRef.current;
        const anchor = container?.querySelector<HTMLElement>(
          '[data-message-id="' + String(saved.messageId) + '"]',
        );
        if (container && anchor) {
          const containerTop = container.getBoundingClientRect().top;
          const currentOffset = anchor.getBoundingClientRect().top - containerTop;
          container.scrollTop += currentOffset - saved.offset;
        }
      } finally {
        if (!cancelled) {
          restoringScrollRef.current = false;
          restoredConversationRef.current = selectedId;
        }
      }
    };

    void restorePosition();
    return () => { cancelled = true; };
  }, [loadingMessages, selectedId, loadMessages]);

  useEffect(() => {
    if (loadingMessages || restoringScrollRef.current) return;
    if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false;
      return;
    }
    const container = messagesContainerRef.current;
    if (!container) return;
    if (!shouldAutoScrollRef.current && !isNearBottomRef.current) return;

    // Initial load starts at the newest message. Later updates only follow
    // automatically when the reader was already near the bottom or sent a message.
    const behavior: ScrollBehavior = shouldAutoScrollRef.current ? "smooth" : "auto";
    shouldAutoScrollRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      container.scrollTo({ top: container.scrollHeight, behavior });
      isNearBottomRef.current = true;
      setHasNewMessages(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages.length, selectedId, loadingMessages]);

  function selectConversation(conversationId: string) {
    setSelectedId(conversationId);
    setMobileConversationOpen(true);
    setDraft("");
  }

  async function loadOlderMessages() {
    if (!selectedId || !messages.length || loadingOlderRef.current || !hasMore) return;
    const container = messagesContainerRef.current;
    if (container) olderScrollPositionRef.current = { height: container.scrollHeight, top: container.scrollTop };
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      await loadMessages(selectedId, { createdAt: messages[0].created_at, id: messages[0].id });
    } catch (cause) {
      olderScrollPositionRef.current = null;
      setError(cause instanceof Error ? cause.message : "Não foi possível carregar mensagens anteriores.");
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }

  function handleMessagesScroll() {
    const container = messagesContainerRef.current;
    if (!container) return;
    const distanceFromBottom = container.scrollHeight - container.clientHeight - container.scrollTop;
    isNearBottomRef.current = distanceFromBottom <= 120;
    // Keep the jump-to-latest control visible whenever the reader is away
    // from the bottom, even if no new message has arrived.
    setHasNewMessages(!isNearBottomRef.current);

    if (!restoringScrollRef.current && selectedId) {
      const containerTop = container.getBoundingClientRect().top;
      const visibleMessages = Array.from(container.querySelectorAll<HTMLElement>("[data-message-id]"));
      const anchor = visibleMessages.find((element) => element.getBoundingClientRect().bottom > containerTop);
      if (anchor) {
        try {
          window.sessionStorage.setItem(
            "incluna-chat-scroll:" + selectedId,
            JSON.stringify({
              messageId: Number(anchor.dataset.messageId),
              offset: anchor.getBoundingClientRect().top - containerTop,
            }),
          );
        } catch {
          // Storage may be unavailable; chat remains fully usable without restoration.
        }
      }
    }

    if (container.scrollTop <= 70 && hasMore && !loadingOlderRef.current) {
      void loadOlderMessages();
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if (!selectedId || !body || sending || body.length > 4000) return;
    setSending(true);
    setError("");
    const pendingStorageKey = "incluna-chat-pending-send:" + selectedId;
    let storedPending: { conversationId?: string; body?: string; requestId?: string } | null = null;
    try {
      const rawPending = window.sessionStorage.getItem(pendingStorageKey);
      if (rawPending) storedPending = JSON.parse(rawPending) as typeof storedPending;
    } catch {
      storedPending = null;
    }
    const pending = pendingSendRef.current?.conversationId === selectedId
      ? pendingSendRef.current
      : storedPending;
    const requestId = pending?.conversationId === selectedId
      && pending.body === body
      && typeof pending.requestId === "string"
      ? pending.requestId
      : window.crypto.randomUUID();
    pendingSendRef.current = { conversationId: selectedId, body, requestId };
    try {
      window.sessionStorage.setItem(pendingStorageKey, JSON.stringify(pendingSendRef.current));
    } catch {
      // In-memory idempotency still protects retries if session storage is unavailable.
    }
    try {
      const { data, error: sendError } = await supabase.rpc("send_message", {
        p_conversation_id: selectedId,
        p_body: body,
        p_client_request_id: requestId,
      });
      if (sendError) throw sendError;
      const sent = (data as ChatMessage[] | null)?.[0];
      if (sent && selectedIdRef.current === selectedId && messagesConversationIdRef.current === selectedId) {
        shouldAutoScrollRef.current = true;
        setHasNewMessages(false);
        setMessages((current) => {
          if (selectedIdRef.current !== selectedId || messagesConversationIdRef.current !== selectedId) return current;
          return current.some((item) => item.id === sent.id) ? current : [...current, sent];
        });
      }
      if (pendingSendRef.current?.requestId === requestId) pendingSendRef.current = null;
      try {
        window.sessionStorage.removeItem(pendingStorageKey);
      } catch {
        // The successful send remains confirmed by the server response.
      }
      if (selectedIdRef.current === selectedId) {
        setDraft((current) => current === body ? "" : current);
      }
      await loadConversations();
      await supabase.rpc("mark_conversation_read", { p_conversation_id: selectedId });
    } catch (cause) {
      if (selectedIdRef.current === selectedId) {
        setError(cause instanceof Error && cause.message.includes("message_rate_limited") ? "Você enviou mensagens muito rapidamente. Aguarde um minuto antes de tentar novamente." : cause instanceof Error && cause.message.includes("too_many_message_links") ? "Envie no máximo três links por mensagem." : cause instanceof Error && (cause.message.includes("unsupported_message_link") || cause.message.includes("invalid_message_link")) ? "Um dos links não é permitido. Use endereços HTTP ou HTTPS válidos, sem dados de acesso." : cause instanceof Error && cause.message.includes("conversation_not_available") ? "Esta conversa não está mais disponível." : cause instanceof Error ? cause.message : "Não foi possível enviar a mensagem.");
      }
    } finally {
      setSending(false);
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  return (
    <main className="chat-page">
      <header className="chat-topbar">
        <div className="chat-topbar-side">
          <Link href="/" className="chat-home-button"><span aria-hidden="true">←</span> Início</Link>
        </div>
        <Link href="/" className="chat-brand" aria-label="Incluna — página inicial">
          <span className="chat-brand-mark" aria-hidden="true"><img src="/incluna-logo.svg" alt="" /></span>
          <span>Incluna</span>
        </Link>
        <div className="chat-topbar-side chat-topbar-right">
          <DonationNavLink />
          <span className="chat-topbar-caption">Mensagens</span>
        </div>
      </header>

      <section className={"chat-layout" + (mobileConversationOpen ? " mobile-conversation-open" : "")}>
        <aside className="chat-matches-panel">
          <div className="chat-panel-heading">
            <div><span className="eyebrow">SUAS CONEXÕES</span><h1>Matches</h1></div>
            <span className="chat-count">{conversations.length}</span>
          </div>
          <div className="chat-matches-list">
            {loading ? <div className="chat-empty-state">Carregando matches…</div> :
              conversations.length === 0 ? <div className="chat-empty-state"><span className="chat-empty-icon">✳</span><strong>Seus matches aparecerão aqui.</strong><span>Quando houver uma conexão mútua, vocês poderão conversar.</span></div> :
              conversations.map((conversation) => {
                const name = displayName(conversation);
                return (
                  <button
                    type="button"
                    key={conversation.conversation_id}
                    className={"chat-match-item" + (selectedId === conversation.conversation_id ? " selected" : "")}
                    onClick={() => selectConversation(conversation.conversation_id)}
                    aria-pressed={selectedId === conversation.conversation_id}
                  >
                    <span className="chat-avatar">{initials(name)}</span>
                    <span className="chat-match-copy">
                      <span className="chat-match-line"><strong>{name}</strong><time>{formatTime(conversation.last_message_at)}</time></span>
                      <span className="chat-match-preview">{conversation.last_message_text || "Vocês deram match! Envie uma mensagem."}</span>
                    </span>
                    {conversation.unread_count > 0 && <span className="chat-unread-count">{conversation.unread_count > 99 ? "99+" : conversation.unread_count}</span>}
                  </button>
                );
              })}
          </div>
        </aside>

        <section className="chat-conversation-panel">
          {!selectedConversation ? (
            <div className="chat-no-selection">
              <span className="chat-empty-icon">✳</span>
              <h2>Uma conversa começa aqui.</h2>
              <p>Selecione um match para trocar mensagens.</p>
            </div>
          ) : (
            <>
              <header className="chat-conversation-header">
                <button type="button" className="chat-mobile-back" onClick={() => setMobileConversationOpen(false)} aria-label="Voltar para matches">←</button>
                <span className="chat-avatar">{initials(displayName(selectedConversation))}</span>
                <div className="chat-contact-info">
                  <strong>{displayName(selectedConversation)}</strong>
                  <span>{typeof selectedConversation.other_public_data?.Age === "string" || typeof selectedConversation.other_public_data?.Age === "number" ? String(selectedConversation.other_public_data.Age) + " anos" : "Match do Incluna"}</span>
                </div>
                <ProfileActionMenu targetProfileId={selectedConversation.other_profile_id} ownProfileId={profileId} context="chat" onComplete={(action) => { if (action === "unmatch" || action === "block") { setConversations((current) => current.filter((item) => item.conversation_id !== selectedConversation.conversation_id)); setSelectedId(null); setMessages([]); setMobileConversationOpen(false); } }} />
              </header>
              <div ref={messagesContainerRef} className="chat-messages-area" onScroll={handleMessagesScroll}>
                {loadingOlder && <div className="chat-load-older" role="status">Carregando mensagens anteriores…</div>}
                {loadingMessages ? <div className="chat-empty-state">Carregando mensagens…</div> :
                  messages.length === 0 ? <div className="chat-first-message"><span>✳</span><strong>Vocês deram match!</strong><p>Que tal começar com um olá?</p></div> :
                  messages.map((message) => {
                    const own = message.sender_profile_id === profileId;
                    return (
                      <article key={message.id} data-message-id={message.id} className={"chat-message-row" + (own ? " own" : " received")}>
                        {!own && <MessageReportButton messageId={message.id} />}
                        <div className="chat-message-bubble">
                          <p>{renderMessageBody(message.body)}</p>
                          <time>{messageTime(message.created_at)}</time>
                        </div>
                      </article>
                    );
                  })}
                {hasNewMessages && <button type="button" className="chat-new-messages-button" aria-label="Ir para a última mensagem" title="Ir para a última mensagem" onClick={() => {
                  const container = messagesContainerRef.current;
                  if (!container) return;
                  container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
                  isNearBottomRef.current = true;
                  setHasNewMessages(false);
                }}>↓</button>}
              </div>
              {error && <p className="chat-error" role="alert">{error}</p>}
              <form className="chat-composer" onSubmit={(event) => void sendMessage(event)}>
                <textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  placeholder="Escreva uma mensagem…"
                  rows={1}
                  maxLength={4000}
                  aria-label="Escreva uma mensagem"
                />
                <button type="submit" disabled={!draft.trim() || sending || draft.trim().length > 4000} aria-label="Enviar mensagem">{sending ? "…" : "➤"}</button>
              </form>
              <span className="chat-composer-hint">Somente mensagens de texto · Enter para enviar · Shift + Enter para pular linha</span>
            </>
          )}
        </section>
      </section>
      {!selectedConversation && error && <p className="chat-page-error" role="alert">{error}</p>}
    </main>
  );
}
