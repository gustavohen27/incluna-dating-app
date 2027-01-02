"use client";

import Link from "next/link";
import { signOut } from "@/app/auth/actions";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactElement } from "react";
import { createClient } from "@/lib/supabase/client";
import { DonationNavLink } from "@/app/components/donation-nav-link";
import { ProfileActionMenu } from "@/app/components/profile-action-menu";
import { MessageReportButton } from "./message-report-button";
import { SuperLikesBalance } from "@/app/components/super-likes-balance";

type ChatConversation = {
  conversation_id: string;
  other_profile_id: number;
  other_public_data: Record<string, unknown>;
  last_message_text: string | null;
  last_message_at: string;
  unread_count: number;
};

type ChatMessageRequest = { request_id: string; other_profile_id: number; other_public_data: Record<string, unknown>; initial_message: string; created_at: string; direction: "incoming" | "outgoing"; status: "pending" | "accepted" | "declined"; conversation_id: string | null };

type ChatMessage = {
  id: number;
  conversation_id: string;
  sender_profile_id: number;
  body: string;
  created_at: string;
  is_deleted?: boolean;
  deleted_at?: string | null;
};

function displayName(conversation: ChatConversation) {
  const name = conversation.other_public_data?.Name;
  return typeof name === "string" && name.trim() ? name.trim() : "Profile";
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase("pt-BR") ?? "").join("") || "I";
}

function ChatAvatar({ profileId, name }: { profileId: number; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="chat-avatar chat-avatar-photo">
      {!failed && <img src={"/api/chat-photos/" + profileId} alt="" onError={() => setFailed(true)} />}
      {failed && <span aria-hidden="true">{initials(name)}</span>}
    </span>
  );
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

function readBroadcastMessageNotice(value: unknown): { conversation_id: string; sender_profile_id: number } | null {
  if (!value || typeof value !== "object") return null;
  const event = value as {
    payload?: { record?: unknown };
    record?: unknown;
  };
  const candidate = event.payload?.record ?? event.record;
  if (!candidate || typeof candidate !== "object") return null;
  const notice = candidate as { conversation_id?: unknown; sender_profile_id?: unknown };
  if (
    typeof notice.conversation_id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(notice.conversation_id) ||
    typeof notice.sender_profile_id !== "number" ||
    !Number.isSafeInteger(notice.sender_profile_id) || notice.sender_profile_id <= 0
  ) return null;
  return {
    conversation_id: notice.conversation_id,
    sender_profile_id: notice.sender_profile_id,
  };
}

function readBroadcastMessageDeleted(value: unknown): { id: number; conversation_id: string; deleted_at: string } | null {
  if (!value || typeof value !== "object") return null;
  const event = value as { payload?: { record?: unknown }; record?: unknown };
  const candidate = event.payload?.record ?? event.record;
  if (!candidate || typeof candidate !== "object") return null;
  const record = candidate as { id?: unknown; conversation_id?: unknown; deleted_at?: unknown };
  const id = typeof record.id === "string" || typeof record.id === "number" ? Number(record.id) : Number.NaN;
  if (
    !Number.isSafeInteger(id) || id <= 0 ||
    typeof record.conversation_id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(record.conversation_id) ||
    typeof record.deleted_at !== "string" || !Number.isFinite(Date.parse(record.deleted_at))
  ) return null;
  return { id, conversation_id: record.conversation_id, deleted_at: record.deleted_at };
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
  const [messageRequests, setMessageRequests] = useState<ChatMessageRequest[]>([]);
  const [connectionTab, setConnectionTab] = useState<"matches" | "requests">("matches");
  const [selectedRequestProfile, setSelectedRequestProfile] = useState<{ profile_id: number; public_data: Record<string, unknown> } | null>(null);
  const [selectedMessageRequest, setSelectedMessageRequest] = useState<ChatMessageRequest | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [requestNotice, setRequestNotice] = useState("");
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [error, setError] = useState("");
  const [mobileConversationOpen, setMobileConversationOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<"pages" | "settings" | null>(null);
  const [activeMessageMenu, setActiveMessageMenu] = useState<number | null>(null);
  const [confirmDeleteMessageId, setConfirmDeleteMessageId] = useState<number | null>(null);
  const [deletingMessageId, setDeletingMessageId] = useState<number | null>(null);
  const chatPageRef = useRef<HTMLElement | null>(null);
  const messageHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressMessageClickRef = useRef(false);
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
  const activeMatches = conversations.filter((conversation) => !messageRequests.some((request) => request.status === "accepted" && request.conversation_id === conversation.conversation_id));

  function openMessageMenu(messageId: number) {
    setConfirmDeleteMessageId(null);
    setActiveMessageMenu(messageId);
  }

  const loadConversations = useCallback(async () => {
    const [{ data, error: queryError }, { data: requestData, error: requestError }] = await Promise.all([
      supabase.rpc("list_my_conversations"),
      supabase.rpc("list_my_message_requests"),
    ]);
    if (queryError) throw queryError;
    if (requestError) throw requestError;
    const rows = (data ?? []) as ChatConversation[];
    const requestRows = (requestData ?? []) as ChatMessageRequest[];
    setConversations(rows);
    setMessageRequests(requestRows);
    const requestedProfileId = requestedProfileIdRef.current;
    const requestedConversation = requestedProfileId === null ? null : rows.find((row) => row.other_profile_id === requestedProfileId);
    if (requestedConversation) {
      setSelectedRequestProfile(null);
      setMobileConversationOpen(true);
    } else if (requestedProfileId !== null) {
      setSelectedId(null);
      setSelectedRequestProfile((current) => current?.profile_id === requestedProfileId ? current : null);
      setMobileConversationOpen(true);
    }
    setSelectedId((current) => requestedConversation?.conversation_id ?? (requestedProfileId !== null && !requestedConversation ? null : current && rows.some((row) => row.conversation_id === current)
      ? current
      : (!isMobile ? rows[0]?.conversation_id ?? null : null)));
    if (!rows.length && !requestRows.length && requestedProfileId === null) {
      setMessages([]);
      setSelectedId(null);
      setMobileConversationOpen(false);
    }
    return rows;
  }, [supabase, isMobile]);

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
        const query = new URLSearchParams(window.location.search);
        const requestProfileId = Number(query.get("requestProfileId"));
        const requestedProfileId = Number(query.get("profileId"));
        const validRequestProfileId = Number.isSafeInteger(requestProfileId) && requestProfileId > 0 ? requestProfileId : null;
        requestedProfileIdRef.current = validRequestProfileId ?? (!window.matchMedia("(max-width: 760px)").matches && Number.isSafeInteger(requestedProfileId) && requestedProfileId > 0 ? requestedProfileId : null);
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError || !authData.user) {
          window.location.assign("/login?next=/chat");
          return;
        }
        const { data: profileRows, error: profileError } = await supabase.rpc("get_my_profile");
        const profile = (profileRows ?? [])[0] as { id: number } | undefined;
        if (profileError || !profile) throw new Error("Could not find your profile.");
        if (!active) return;
        setProfileId(Number(profile.id));
        const loadedConversations = await loadConversations();
        if (validRequestProfileId !== null) {
          const { data: requestRows, error: requestsError } = await supabase.rpc("list_my_message_requests");
          if (requestsError) throw requestsError;
          const requests = (requestRows ?? []) as ChatMessageRequest[];
          const matchingRequest = requests.find((request) => request.other_profile_id === validRequestProfileId);
          const existing = loadedConversations.find((row) => row.other_profile_id === validRequestProfileId);
          if (matchingRequest?.status === "accepted" && matchingRequest.conversation_id) {
            setConnectionTab("requests");
            setSelectedMessageRequest(null);
            setSelectedRequestProfile(null);
            setSelectedId(matchingRequest.conversation_id);
            setMobileConversationOpen(true);
          } else if (matchingRequest) {
            setConnectionTab("requests");
            setSelectedMessageRequest(matchingRequest);
            setSelectedRequestProfile(null);
            setSelectedId(null);
            selectedIdRef.current = null;
            setMessages([]);
            messagesConversationIdRef.current = null;
            setMobileConversationOpen(true);
          } else if (existing) {
            setConnectionTab("matches");
            setSelectedRequestProfile(null);
            setSelectedId(existing.conversation_id);
            setMobileConversationOpen(true);
          } else {
            const { data: targetRows, error: targetError } = await supabase.rpc("get_profile_for_message_request", { p_profile_id: validRequestProfileId });
            if (targetError) throw targetError;
            const target = ((targetRows ?? []) as Array<{ profile_id: number; public_data: Record<string, unknown> }>)[0];
            if (!target) throw new Error("This profile is no longer available for a message request.");
            setSelectedRequestProfile(target);
            setSelectedMessageRequest(null);
            setSelectedId(null);
            selectedIdRef.current = null;
            setConnectionTab("requests");
            setMobileConversationOpen(true);
          }
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load the chat.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void initialize();
    return () => { active = false; };
  }, [loadConversations, supabase]);

  useEffect(() => {
    const viewport = window.visualViewport;
    const updateChatViewport = () => {
      const page = chatPageRef.current;
      if (!page || !viewport) return;
      page.style.setProperty("--chat-visual-height", `${Math.round(viewport.height)}px`);
      page.style.setProperty("--chat-visual-top", `${Math.round(viewport.offsetTop)}px`);
    };
    updateChatViewport();
    viewport?.addEventListener("resize", updateChatViewport);
    viewport?.addEventListener("scroll", updateChatViewport);
    window.addEventListener("resize", updateChatViewport);
    return () => {
      viewport?.removeEventListener("resize", updateChatViewport);
      viewport?.removeEventListener("scroll", updateChatViewport);
      window.removeEventListener("resize", updateChatViewport);
    };
  }, []);

  useEffect(() => () => {
    if (messageHoldTimerRef.current) clearTimeout(messageHoldTimerRef.current);
  }, []);

  useEffect(() => {
    if (!mobilePanel) return;
    window.history.pushState({ inclunaChatPanel: mobilePanel }, "");
    const closePanel = () => setMobilePanel(null);
    window.addEventListener("popstate", closePanel);
    return () => window.removeEventListener("popstate", closePanel);
  }, [mobilePanel]);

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
        if (active) setError(cause instanceof Error ? cause.message : "Could not load messages.");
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
      if (eventName === "message_deleted") {
        const deleted = readBroadcastMessageDeleted(payload);
        if (!deleted) return;
        if (deleted.conversation_id === selectedIdRef.current && (!isMobile || mobileConversationOpen)) {
          setMessages((current) => current.map((message) => message.id === deleted.id
            ? { ...message, body: "", is_deleted: true, deleted_at: deleted.deleted_at }
            : message));
          setActiveMessageMenu(null);
          setConfirmDeleteMessageId(null);
        }
        void loadConversations();
        return;
      }
      if (eventName !== "message") return;
      const notice = readBroadcastMessageNotice(payload);
      if (!notice) return;
      const openConversationId = selectedIdRef.current;
      if (notice.conversation_id === openConversationId && (!isMobile || mobileConversationOpen)) {
        const wasNearBottom = isNearBottomRef.current;
        shouldAutoScrollRef.current = wasNearBottom;
        if (!wasNearBottom && notice.sender_profile_id !== profileId) setHasNewMessages(true);

        // The broadcast carries no message content. Fetch it through the
        // session- and participant-authorized RPC instead.
        void loadMessages(notice.conversation_id)
          .then(async () => {
            if (notice.sender_profile_id !== profileId) {
              const { error: readError } = await supabase.rpc("mark_conversation_read", {
                p_conversation_id: notice.conversation_id,
              });
              if (readError) throw readError;
            }
            await loadConversations();
          })
          .catch((cause) => {
            setError(cause instanceof Error ? cause.message : "Could not sync messages.");
          });
        return;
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
          throw new Error("Your session has expired. Sign in again to continue using the chat.");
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
          .on("broadcast", { event: "message_deleted" }, handleInboxEvent)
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
                if (active) setError(cause instanceof Error ? cause.message : "Could not sync the chat.");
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
                setError("Supabase rejected real-time chat authentication. Refresh the page; if the problem continues, sign in again.");
                return;
              }

              if (/InvalidJWTExpiration|expired/i.test(reason)) {
                setError("Refreshing chat session…");
                void supabase.auth.refreshSession().then(async ({ data, error: refreshError }) => {
                  if (!active) return;
                  if (refreshError || !data.session?.access_token) {
                    setError("Your session has expired. Sign in again to continue using the chat.");
                    return;
                  }
                  await supabase.realtime.setAuth(data.session.access_token);
                  scheduleReconnect(true);
                }).catch(() => {
                  if (active) setError("Could not refresh the chat session. Please sign in again.");
                });
                return;
              }

              setError("The real-time connection was interrupted. Trying to reconnect…");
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
            setError(cause instanceof Error ? cause.message : "Could not reconnect to real-time chat.");
            scheduleReconnect();
          }
        });
      }, delay);
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        connected = false;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        if (fallbackTimer) clearInterval(fallbackTimer);
        fallbackTimer = null;
        if (channel) {
          const signedOutChannel = channel;
          channel = null;
          void supabase.removeChannel(signedOutChannel);
        }
        if (active) window.location.assign("/login?next=/chat");
        return;
      }

      const accessToken = session?.access_token;
      if (!accessToken || (event !== "TOKEN_REFRESHED" && event !== "SIGNED_IN" && event !== "INITIAL_SESSION")) return;
      // Defer until the auth callback releases its internal lock.
      queueMicrotask(() => {
        if (active) void supabase.realtime.setAuth(accessToken);
      });
    });
    authSubscription = authListener.subscription;

    const handleOnline = () => scheduleReconnect(true);
    async function validateSessionAndRefresh(): Promise<boolean> {
      let sessionIsActive: boolean | null = null;
      try {
        const { data, error: sessionCheckError } = await supabase.rpc("session_is_active");
        if (sessionCheckError) throw sessionCheckError;
        sessionIsActive = data === true;
      } catch (error) {
        if (!active) return false;
        console.error("Could not verify chat session; temporarily closing Realtime access", error);
        connected = false;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        if (channel) {
          const unverifiedChannel = channel;
          channel = null;
          await supabase.removeChannel(unverifiedChannel);
        }
        setError("Could not verify your session because of a temporary connection problem. Retrying automatically…");
        return false;
      }
      if (!active) return false;
      if (sessionIsActive !== true) {
        connected = false;
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        if (fallbackTimer) clearInterval(fallbackTimer);
        fallbackTimer = null;
        if (channel) {
          const revokedChannel = channel;
          channel = null;
          await supabase.removeChannel(revokedChannel);
        }
        window.location.assign("/login?next=/chat");
        return false;
      }
      await refreshChatAfterRealtimeConnect();
      return true;
    }

    const handleVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (!connected) {
        void validateSessionAndRefresh()
          .then((sessionIsActive) => {
            if (sessionIsActive) scheduleReconnect(true);
          })
          .catch(() => undefined);
      } else {
        void validateSessionAndRefresh().catch(() => undefined);
      }
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("focus", handleVisibility);
    document.addEventListener("visibilitychange", handleVisibility);

    // Realtime is the fast path, but a silently stalled socket may never emit
    // CHANNEL_ERROR. Keep a low-frequency server sync as a safety net even
    // while the channel reports SUBSCRIBED.
    fallbackTimer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void validateSessionAndRefresh()
        .then((sessionIsActive) => {
          if (sessionIsActive) {
            setError((current) =>
              current === "The real-time connection was interrupted. Trying to reconnect…" ||
              current === "Could not verify your session because of a temporary connection problem. Retrying automatically…"
                ? ""
                : current
            );
            if (!connected) scheduleReconnect(true);
          }
        })
        .catch(() => undefined);
    }, 10000);

    void subscribe().catch((cause) => {
      if (active) {
        setError(cause instanceof Error ? cause.message : "Could not connect to real-time chat.");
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
    setConnectionTab("matches");
    requestedProfileIdRef.current = null;
    setSelectedRequestProfile(null);
    setSelectedMessageRequest(null);
    setMessages([]);
    messagesConversationIdRef.current = null;
    shouldAutoScrollRef.current = true;
    isNearBottomRef.current = true;
    setHasNewMessages(false);
    setSelectedId(conversationId);
    setMobileConversationOpen(true);
    setActiveMessageMenu(null);
    setDraft("");
  }

  function backToMatches() {
    // Preserve the active inbox: accepted request conversations return to Requests.
    requestedProfileIdRef.current = null;
    window.history.replaceState({}, "", "/chat");
    setSelectedRequestProfile(null);
    setSelectedMessageRequest(null);
    setMobileConversationOpen(false);
    setSelectedId(null);
    selectedIdRef.current = null;
    messagesConversationIdRef.current = null;
    setMessages([]);
    setDraft("");
    setActiveMessageMenu(null);
    setHasNewMessages(false);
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
      setError(cause instanceof Error ? cause.message : "Could not load earlier messages.");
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

  async function deleteMessage(messageId: number) {
    if (!selectedId || deletingMessageId !== null) return;
    setDeletingMessageId(messageId);
    setError("");
    try {
      const { data, error: deleteError } = await supabase.rpc("delete_chat_message", {
        p_message_id: messageId,
      });
      if (deleteError) throw deleteError;
      const deletedAt = typeof data === "string" && Number.isFinite(Date.parse(data))
        ? data
        : new Date().toISOString();
      setMessages((current) => current.map((message) => message.id === messageId
        ? { ...message, body: "", is_deleted: true, deleted_at: deletedAt }
        : message));
      setActiveMessageMenu(null);
      setConfirmDeleteMessageId(null);
      await loadConversations();
    } catch (cause) {
      setError(cause instanceof Error && cause.message.includes("message_not_owned")
        ? "You can only delete messages you sent."
        : cause instanceof Error && cause.message.includes("conversation_not_available")
          ? "This conversation is no longer available."
          : cause instanceof Error
            ? cause.message
            : "Could not delete this message.");
    } finally {
      setDeletingMessageId(null);
    }
  }

  async function respondToRequest(request: ChatMessageRequest, accept: boolean) {
    if (busyRequestId !== null) return;
    setBusyRequestId(request.request_id);
    setError("");
    setRequestNotice("");
    try {
      const { data: conversationId, error: responseError } = await supabase.rpc("respond_to_message_request", {
        p_request_id: request.request_id,
        p_accept: accept,
      });
      if (responseError) throw responseError;
      await loadConversations();
      if (accept && typeof conversationId === "string") {
        setSelectedMessageRequest(null);
        selectConversation(conversationId);
        setConnectionTab("requests");
        setRequestNotice("Request accepted. You can continue the conversation here in Requests.");
      } else {
        setSelectedMessageRequest((current) => current?.request_id === request.request_id ? { ...current, status: "declined" } : current);
        setRequestNotice("Message request declined.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this message request.");
    } finally {
      setBusyRequestId(null);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = draft.trim();
    if ((!selectedId && !selectedRequestProfile) || !body || sending || body.length > 4000) return;
    if (!selectedId && selectedRequestProfile) {
      setSending(true);
      setError("");
      try {
        const { error: requestError } = await supabase.rpc("create_message_request", {
          p_target_profile_id: selectedRequestProfile.profile_id,
          p_body: body,
        });
        if (requestError) throw requestError;
        setDraft("");
        setRequestNotice("Message request sent. They can accept it to start a conversation.");
        setSelectedRequestProfile(null);
        requestedProfileIdRef.current = null;
        setConnectionTab("requests");
        setMobileConversationOpen(false);
        await loadConversations();
        window.history.replaceState({}, "", "/chat");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not send this message request.");
      } finally {
        setSending(false);
      }
      return;
    }
    const conversationId = selectedConversation?.conversation_id;
    if (!conversationId) return;
    setSending(true);
    setError("");
    const pendingStorageKey = "incluna-chat-pending-send:" + conversationId;
    let storedPending: { conversationId?: string; body?: string; requestId?: string } | null = null;
    try {
      const rawPending = window.sessionStorage.getItem(pendingStorageKey);
      if (rawPending) storedPending = JSON.parse(rawPending) as typeof storedPending;
    } catch {
      storedPending = null;
    }
    const pending = pendingSendRef.current?.conversationId === conversationId
      ? pendingSendRef.current
      : storedPending;
    const requestId = pending?.conversationId === conversationId
      && pending.body === body
      && typeof pending.requestId === "string"
      ? pending.requestId
      : window.crypto.randomUUID();
    pendingSendRef.current = { conversationId: conversationId, body, requestId };
    try {
      window.sessionStorage.setItem(pendingStorageKey, JSON.stringify(pendingSendRef.current));
    } catch {
      // In-memory idempotency still protects retries if session storage is unavailable.
    }
    try {
      const { data, error: sendError } = await supabase.rpc("send_message", {
        p_conversation_id: conversationId,
        p_body: body,
        p_client_request_id: requestId,
      });
      if (sendError) throw sendError;
      const sent = (data as ChatMessage[] | null)?.[0];
      if (sent && selectedIdRef.current === conversationId && messagesConversationIdRef.current === conversationId) {
        shouldAutoScrollRef.current = true;
        setHasNewMessages(false);
        setMessages((current) => {
          if (selectedIdRef.current !== conversationId || messagesConversationIdRef.current !== conversationId) return current;
          return current.some((item) => item.id === sent.id) ? current : [...current, sent];
        });
      }
      if (pendingSendRef.current?.requestId === requestId) pendingSendRef.current = null;
      try {
        window.sessionStorage.removeItem(pendingStorageKey);
      } catch {
        // The successful send remains confirmed by the server response.
      }
      if (selectedIdRef.current === conversationId) {
        setDraft((current) => current === body ? "" : current);
      }
      await loadConversations();
      await supabase.rpc("mark_conversation_read", { p_conversation_id: conversationId });
    } catch (cause) {
      if (selectedIdRef.current === conversationId) {
        setError(cause instanceof Error && cause.message.includes("message_rate_limited") ? "You are sending messages too quickly. Wait one minute before trying again." : cause instanceof Error && cause.message.includes("too_many_message_links") ? "Send no more than three links per message." : cause instanceof Error && (cause.message.includes("unsupported_message_link") || cause.message.includes("invalid_message_link")) ? "One of the links is not allowed. Use valid HTTP or HTTPS addresses without login credentials." : cause instanceof Error && cause.message.includes("conversation_not_available") ? "This conversation is no longer available." : cause instanceof Error ? cause.message : "Could not send the message.");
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
    <main className="chat-page" ref={chatPageRef} onClick={(event) => {
      if (activeMessageMenu !== null && !(event.target as HTMLElement).closest(".chat-message-context-menu")) {
        if (suppressMessageClickRef.current) { suppressMessageClickRef.current = false; return; }
        setActiveMessageMenu(null);
        setConfirmDeleteMessageId(null);
      }
    }}>
      <div className={"mobile-discovery-controls" + (mobilePanel ? " mobile-panel-open mobile-panel-" + mobilePanel : "")}>
        {mobilePanel === null ? (
          <>
            <button type="button" aria-label="Open pages" onClick={() => setMobilePanel("pages")}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.7" /></svg></button>
            <span className="mobile-incluna-mark"><span className="brand-mark"><img src="/incluna-logo.svg" alt="" /></span></span>
            <button type="button" aria-label="Open menu" onClick={() => setMobilePanel("settings")}>☰</button>
          </>
        ) : (
          <div className="mobile-panel-heading">
            <strong>{mobilePanel === "pages" ? "Pages" : "Menu"}</strong>
            <button type="button" aria-label="Close menu" onClick={() => setMobilePanel(null)}>×</button>
          </div>
        )}
        {mobilePanel === "pages" && (
          <nav className="mobile-card-menu" aria-label="Pages" onClick={(event) => { if (event.target === event.currentTarget) setMobilePanel(null); }}>
            <Link href="/">◈ Discover</Link>
            <Link href="/recomendacoes">✧ Recommendations</Link>
            <Link href="/perfis-passados">↶ Passed profiles</Link>
            <Link href="/matches">♡ Matches</Link>
            <Link href="/curtidas-recebidas">↙ People Who Like You</Link>
            <Link href="/curtidas-enviadas">↗ Likes sent</Link>
            <Link href="/super-likes">★ Super Likes</Link>
            <Link href="/pessoas-bloqueadas">⊘ Blocked people</Link>
          </nav>
        )}
        {mobilePanel === "settings" && (
          <nav className="mobile-card-menu" aria-label="Menu" onClick={(event) => { if (event.target === event.currentTarget) setMobilePanel(null); }}>
            <Link href="/chat">✉ Messages</Link>
            <Link href="/perfil">↗ Profile</Link>
            <Link href="/configuracoes">⚙ Account settings</Link>
            <Link className="mobile-donation-link" href="/apoie">♡ Apoiar</Link>
            <form action={signOut} className="mobile-signout-form"><button type="submit">↪ Sign out</button></form>
          </nav>
        )}
      </div>
      <header className="chat-topbar">
        <div className="chat-topbar-side">
          <Link href="/" className="chat-home-button"><span aria-hidden="true">←</span> Home</Link>
        </div>
        <Link href="/" className="chat-brand" aria-label="Incluna — home page">
          <span className="chat-brand-mark" aria-hidden="true"><img src="/incluna-logo.svg" alt="" /></span>
          <span>Incluna</span>
        </Link>
        <div className="chat-topbar-side chat-topbar-right">
          <DonationNavLink /><SuperLikesBalance />
          <span className="chat-topbar-caption">Messages</span>
        </div>
      </header>

      <section className={"chat-layout" + (mobileConversationOpen ? " mobile-conversation-open" : "")}>
        <aside className="chat-matches-panel">
          <div className="chat-panel-heading">
            <div className="chat-heading-title">
              <span className="eyebrow">{connectionTab === "matches" ? "YOUR CONNECTIONS" : "YOUR REQUESTS"}</span>

            </div>
            <div className="chat-heading-controls">
              <select className="chat-connection-select" aria-label="Choose connections list" value={connectionTab}
                onChange={(event) => {
                  const nextTab = event.target.value as "matches" | "requests";
                  requestedProfileIdRef.current = null;
                  window.history.replaceState({}, "", "/chat");
                  setConnectionTab(nextTab);
                  setSelectedRequestProfile(null);
                  setSelectedMessageRequest(null);
                  setSelectedId(null);
                  selectedIdRef.current = null;
                  setMessages([]);
                  messagesConversationIdRef.current = null;
                  setMobileConversationOpen(false);
                }}>
                <option value="matches">Matches</option>
                <option value="requests">Requests</option>
              </select>
              <span className="chat-count">{connectionTab === "matches" ? activeMatches.length : messageRequests.length}</span>
            </div>
          </div>
          <div className="chat-matches-list">
            {loading ? <div className="chat-empty-state">Loading…</div> : connectionTab === "matches" ? (
              activeMatches.length === 0 ? <div className="chat-empty-state"><span className="chat-empty-icon">✳</span><strong>Your Matches will appear here.</strong><span>When you have a mutual connection, you will be able to chat.</span></div> :
              activeMatches.map((conversation) => {
                const name = displayName(conversation);
                return (
                  <button type="button" key={conversation.conversation_id} className={"chat-match-item" + (selectedId === conversation.conversation_id ? " selected" : "")} onClick={() => selectConversation(conversation.conversation_id)} aria-pressed={selectedId === conversation.conversation_id}>
                    <ChatAvatar profileId={conversation.other_profile_id} name={name} />
                    <span className="chat-match-copy">
                      <span className="chat-match-line"><strong>{name}</strong><time>{formatTime(conversation.last_message_at)}</time></span>
                      <span className="chat-match-preview">{conversation.last_message_text || "You matched! Send a message."}</span>
                    </span>
                    {conversation.unread_count > 0 && <span className="chat-unread-count">{conversation.unread_count > 99 ? "99+" : conversation.unread_count}</span>}
                  </button>
                );
              })
            ) : messageRequests.length === 0 ? (
              <div className="chat-empty-state"><span className="chat-empty-icon">✉</span><strong>No message requests yet.</strong><span>Messages from people you are not matched with will appear here.</span></div>
            ) : messageRequests.map((request) => {
              const name = typeof request.other_public_data?.Name === "string" ? request.other_public_data.Name : "Profile";
              return (
                <button type="button" key={request.request_id}
                  className={"chat-match-item" + (selectedMessageRequest?.request_id === request.request_id ? " selected" : "")}
                  onClick={() => {
                    if (request.status === "accepted" && request.conversation_id) {
                      setSelectedMessageRequest(null);
                      selectConversation(request.conversation_id);
                      setConnectionTab("requests");
                      return;
                    }
                    setSelectedMessageRequest(request);
                    setSelectedRequestProfile(null);
                    setSelectedId(null);
                    selectedIdRef.current = null;
                    setMessages([]);
                    messagesConversationIdRef.current = null;
                    setConnectionTab("requests");
                    setMobileConversationOpen(true);
                    setRequestNotice("");
                  }}>
                  <ChatAvatar profileId={request.other_profile_id} name={name} />
                  <span className="chat-match-copy">
                    <span className="chat-match-line"><strong>{name}</strong><time>{formatTime(request.created_at)}</time></span>
                    <span className="chat-match-preview">{request.initial_message}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        <section className="chat-conversation-panel">
          {selectedMessageRequest ? (
            <>
              <header className="chat-conversation-header">
                <button type="button" className="chat-mobile-back" onClick={backToMatches} aria-label="Back to connections">←</button>
                <div className="chat-contact-identity">
                  <ChatAvatar profileId={selectedMessageRequest.other_profile_id} name={typeof selectedMessageRequest.other_public_data.Name === "string" ? selectedMessageRequest.other_public_data.Name : "Profile"} />
                  <div className="chat-contact-info"><strong>{typeof selectedMessageRequest.other_public_data.Name === "string" ? selectedMessageRequest.other_public_data.Name : "Profile"}</strong><small>Message request</small></div>
                </div>
                {profileId !== null && <ProfileActionMenu targetProfileId={selectedMessageRequest.other_profile_id} ownProfileId={profileId} context="chat-request" />}
              </header>
              <div className="chat-request-body">
                <div className="chat-request-underlay" aria-hidden="true">
                  <div className="chat-messages-area chat-request-message-area">
                    <article className={"chat-message-row " + (selectedMessageRequest.direction === "outgoing" ? "own" : "received")}>
                      <div className="chat-message-bubble"><p>{selectedMessageRequest.initial_message}</p><time>{messageTime(selectedMessageRequest.created_at)}</time></div>
                    </article>
                  </div>
                  <form className="chat-composer chat-request-disabled-composer" onSubmit={(event) => event.preventDefault()}>
                    <textarea value="" disabled placeholder="Accept the request to reply…" rows={1} aria-label="Accept the request to reply" />
                    <button type="submit" disabled aria-label="Send message">→</button>
                  </form>
                  <span className="chat-composer-hint">Text messages only · Enter to send · Shift + Enter for a new line</span>
                </div>
                <div className="chat-request-review-overlay" role="dialog" aria-modal="true" aria-label="Review message request">
                  <div className="chat-request-review-card">
                    <strong className="chat-request-review-title">{selectedMessageRequest.status === "declined" ? "Request declined" : selectedMessageRequest.direction === "incoming" ? "Wants to start a conversation" : "Your request was sent"}</strong>
                    <p>{selectedMessageRequest.status === "declined" ? (selectedMessageRequest.direction === "incoming" ? "You declined this message request. The conversation will not be opened." : "The recipient declined your message request. The conversation will not be opened.") : selectedMessageRequest.direction === "incoming" ? "Review the first message and decide whether to open this conversation." : "Your first message is waiting for the recipient to accept the request."}</p>
                    <blockquote>{selectedMessageRequest.initial_message}</blockquote>
                    <small>Sent {formatTime(selectedMessageRequest.created_at)}</small>
                    {selectedMessageRequest.status === "pending" && selectedMessageRequest.direction === "incoming" ? (
                      <div className="chat-request-actions chat-request-inline-actions">
                        <button type="button" disabled={busyRequestId !== null} onClick={() => void respondToRequest(selectedMessageRequest, true)}>{busyRequestId === selectedMessageRequest.request_id ? "Please wait…" : "Accept"}</button>
                        <button type="button" className="secondary" disabled={busyRequestId !== null} onClick={() => void respondToRequest(selectedMessageRequest, false)}>Decline</button>
                      </div>
                    ) : (
                      <span className={"chat-request-pending" + (selectedMessageRequest.status === "declined" ? " chat-request-declined" : "")}>{selectedMessageRequest.status === "declined" ? "Request declined" : "Waiting for response"}</span>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : selectedRequestProfile ? (
            <>
              <header className="chat-conversation-header">
                <button type="button" className="chat-mobile-back" onClick={backToMatches} aria-label="Back to connections">←</button>
                <div className="chat-contact-identity">
                  <ChatAvatar profileId={selectedRequestProfile.profile_id} name={typeof selectedRequestProfile.public_data.Name === "string" ? selectedRequestProfile.public_data.Name : "Profile"} />
                  <div className="chat-contact-info"><strong>{typeof selectedRequestProfile.public_data.Name === "string" ? selectedRequestProfile.public_data.Name : "Profile"}</strong><small>New message request</small></div>
                </div>
              </header>
              <div className="chat-request-compose-intro"><span className="chat-empty-icon">✉</span><h2>Start a conversation.</h2><p>Your message will arrive as a request. They can accept it before a chat is created.</p></div>
              {error && <p className="chat-error" role="alert">{error}</p>}
              <form className="chat-composer" onSubmit={(event) => void sendMessage(event)}>
                <textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleComposerKeyDown} placeholder="Write your first message…" rows={1} maxLength={4000} aria-label="Write your first message" />
                <button type="submit" disabled={!draft.trim() || sending || draft.trim().length > 4000} aria-label="Send message request">{sending ? "…" : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20.5 22 12 3 3.5l2.2 7.1L16 12l-10.8 1.4L3 20.5Z" fill="currentColor" /></svg>}</button>
              </form>
              <span className="chat-composer-hint">The recipient must accept your request before the conversation opens.</span>
            </>
          ) : !selectedConversation ? (
            <div className="chat-no-selection">
              <span className="chat-empty-icon">✳</span>
              <h2>A conversation starts here.</h2>
              <p>{connectionTab === "matches" ? "Select a Match to start chatting." : "Select an incoming request or return to Matches."}</p>
            </div>
          ) : (
            <>
              <header className="chat-conversation-header">
                <button type="button" className="chat-mobile-back" onClick={backToMatches} aria-label="Back to Matches">←</button>
                <div className="chat-contact-identity">
                  <ChatAvatar profileId={selectedConversation.other_profile_id} name={displayName(selectedConversation)} />
                  <div className="chat-contact-info">
                    <strong>{displayName(selectedConversation)}</strong>
                  </div>
                </div>
                <ProfileActionMenu targetProfileId={selectedConversation.other_profile_id} ownProfileId={profileId} context="chat" onComplete={(action) => { if (action === "unmatch" || action === "block") { setConversations((current) => current.filter((item) => item.conversation_id !== selectedConversation.conversation_id)); setSelectedId(null); setMessages([]); setMobileConversationOpen(false); } }} />
              </header>
              <div ref={messagesContainerRef} className="chat-messages-area" onScroll={handleMessagesScroll}>
                {loadingOlder && <div className="chat-load-older" role="status">Loading earlier messages…</div>}
                {loadingMessages ? <div className="chat-empty-state">Loading messages…</div> :
                  messages.length === 0 ? <div className="chat-first-message"><span>✳</span><strong>You matched!</strong><p>How about starting with a hello?</p></div> :
                  messages.map((message) => {
                    const own = message.sender_profile_id === profileId;
                    const deleted = Boolean(message.is_deleted);
                    return (
                      <article
                        key={message.id}
                        data-message-id={message.id}
                        className={"chat-message-row" + (own ? " own" : " received") + (activeMessageMenu === message.id ? " has-context-menu" : "")}
                        onContextMenu={(event) => { event.preventDefault(); openMessageMenu(message.id); }}
                      >
                        {!deleted && (
                          <button
                            type="button"
                            className="chat-message-menu-trigger"
                            aria-label="Message options"
                            aria-expanded={activeMessageMenu === message.id}
                            onClick={(event) => {
                              event.stopPropagation();
                              if (activeMessageMenu === message.id) setActiveMessageMenu(null);
                              else openMessageMenu(message.id);
                            }}
                          >⋮</button>
                        )}
                        <div
                          className={"chat-message-bubble" + (deleted ? " deleted" : "")}
                          onClick={(event) => {
                            if (!isMobile || deleted) return;
                            event.stopPropagation();
                            if (suppressMessageClickRef.current) {
                              suppressMessageClickRef.current = false;
                              return;
                            }
                            if (activeMessageMenu === message.id) setActiveMessageMenu(null);
                            else openMessageMenu(message.id);
                          }}
                          onPointerDown={(event) => {
                            if (deleted || event.pointerType === "touch" || event.button !== 0) return;
                            if (messageHoldTimerRef.current) clearTimeout(messageHoldTimerRef.current);
                            messageHoldTimerRef.current = setTimeout(() => {
                              suppressMessageClickRef.current = true;
                              openMessageMenu(message.id);
                              setConfirmDeleteMessageId(null);
                            }, 520);
                          }}
                          onPointerUp={() => {
                            if (messageHoldTimerRef.current) clearTimeout(messageHoldTimerRef.current);
                            messageHoldTimerRef.current = null;
                          }}
                          onPointerLeave={() => {
                            if (messageHoldTimerRef.current) clearTimeout(messageHoldTimerRef.current);
                            messageHoldTimerRef.current = null;
                          }}
                          onPointerCancel={() => {
                            if (messageHoldTimerRef.current) clearTimeout(messageHoldTimerRef.current);
                            messageHoldTimerRef.current = null;
                          }}
                          onTouchStart={() => {
                            if (deleted) return;
                            if (messageHoldTimerRef.current) clearTimeout(messageHoldTimerRef.current);
                            messageHoldTimerRef.current = setTimeout(() => {
                              suppressMessageClickRef.current = true;
                              setActiveMessageMenu(message.id);
                              setConfirmDeleteMessageId(null);
                            }, 520);
                          }}
                          onTouchEnd={() => {
                            if (messageHoldTimerRef.current) clearTimeout(messageHoldTimerRef.current);
                            messageHoldTimerRef.current = null;
                          }}
                          onTouchMove={() => {
                            if (messageHoldTimerRef.current) clearTimeout(messageHoldTimerRef.current);
                            messageHoldTimerRef.current = null;
                          }}
                          onTouchCancel={() => {
                            if (messageHoldTimerRef.current) clearTimeout(messageHoldTimerRef.current);
                            messageHoldTimerRef.current = null;
                          }}
                        >
                          <p className={deleted ? "chat-message-deleted" : undefined}>
                            {deleted ? "This message was deleted." : renderMessageBody(message.body)}
                          </p>
                          <time>{messageTime(message.created_at)}</time>
                        </div>
                        {activeMessageMenu === message.id && (
                          <div
                            className="chat-message-context-menu"
                            role="menu"
                            onClick={(event) => event.stopPropagation()}
                          >
                            {!deleted && <button type="button" role="menuitem" onClick={() => {
                              void navigator.clipboard.writeText(message.body).then(() => setActiveMessageMenu(null)).catch(() => setError("Could not copy this message."));
                            }}>Copy message</button>}
                            {!own && !deleted && <MessageReportButton messageId={message.id} />}
                            {own && !deleted && (confirmDeleteMessageId === message.id ? (
                              <div className="chat-message-delete-confirm">
                                <span>Delete this message for both people?</span>
                                <button type="button" role="menuitem" disabled={deletingMessageId === message.id} onClick={() => void deleteMessage(message.id)}>
                                  {deletingMessageId === message.id ? "Deleting…" : "Confirm delete"}
                                </button>
                                <button type="button" role="menuitem" disabled={deletingMessageId === message.id} onClick={() => setConfirmDeleteMessageId(null)}>Cancel</button>
                              </div>
                            ) : (
                              <button type="button" role="menuitem" onClick={() => setConfirmDeleteMessageId(message.id)}>Delete message</button>
                            ))}
                            <button type="button" role="menuitem" onClick={() => { setConfirmDeleteMessageId(null); setActiveMessageMenu(null); }}>Close</button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                {hasNewMessages && <button type="button" className="chat-new-messages-button" aria-label="Go to latest message" title="Go to latest message" onClick={() => {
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
                  placeholder="Write a message…"
                  rows={1}
                  maxLength={4000}
                  aria-label="Write a message"
                />
                <button type="submit" disabled={!draft.trim() || sending || draft.trim().length > 4000} aria-label="Send message">{sending ? "…" : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 20.5 22 12 3 3.5l2.2 7.1L16 12l-10.8 1.4L3 20.5Z" fill="currentColor" /></svg>}</button>
              </form>
              <span className="chat-composer-hint">Text messages only · Enter to send · Shift + Enter for a new line</span>
            </>
          )}
        </section>
      </section>
      {requestNotice && <p className="chat-page-notice" role="status">{requestNotice}</p>}
      {!selectedConversation && !selectedRequestProfile && error && <p className="chat-page-error" role="alert">{error}</p>}
    </main>
  );
}
