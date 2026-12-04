"use client";

import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Heading, Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, CalendarClock, ChartColumn, Check, createLucideIcon, History, LockKeyhole, Menu, MessageSquare, MoreHorizontal, Pencil, Pin, Plus, Search, Share2, Trash2, X } from "lucide-react";
import type { ChatMention } from "@/lib/global-search";
import { fetchChatConversations, type ChatConversation } from "@/lib/chat-history";
import DashboardAssistantBox from "../dashboard/DashboardAssistantBox";
import DashboardGreeting from "../dashboard/DashboardGreeting";
import { fillAssistantPrompt, QUICK_PROMPTS } from "../dashboard/DashboardQuickActions";
import { createChatStreamDecoder, preserveInterruptedReply, formatTurnNotice, turnNotice, type ToolOutcome, type ToolProgress as Progress } from "@/lib/chat-progress";
import ToolProgress from "@/components/chat/ToolProgress";
import AssistantMessage from "@/components/chat/AssistantMessage";
import WorkflowCard from "@/components/chat/WorkflowCard";
import type { WorkflowAction } from "@/lib/chat-workflows";
import styles from "./ChatInterface.module.css";

type Message = {
  role: "user" | "assistant";
  content: string;
  created_at?: string;
  actions?: WorkflowAction[];
};

const floatingPromptId = "floating-assistant-prompt";
const floatingChatInsets = "px-4 sm:px-6";
const floatingMessageInsets = "px-6 sm:px-8";

const floatingQuickPrompts = [
  ...QUICK_PROMPTS,
  {
    label: "Voir mes échéances",
    icon: CalendarClock,
    prompt: "Quelles factures fournisseurs dois-je payer dans les 7 prochains jours, et lesquelles sont déjà en retard ?",
  },
  {
    label: "Comparer mes encaissements",
    icon: ChartColumn,
    prompt: "Compare mes encaissements du mois en cours à ceux du mois précédent sur le même nombre de jours.",
  },
];

const PanelCloseIcon = createLucideIcon("PanelClose", [
  ["path", { d: "m6 6 12 12M18 6 6 18", key: "cross" }],
]);

const WELCOME: Message = {
  role: "assistant",
  content:
    "Bonjour, je suis l’agent Mohasib. Je peux analyser vos données comptables et agir dans Mohasib. Demandez-moi par exemple de préparer une facture pour un client.",
};

function messageDayKey(value?: string) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function messageDayLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return "Aujourd’hui";
  if (date.toDateString() === yesterday.toDateString()) return "Hier";
  return date.toLocaleDateString("fr-MA", { day: "numeric", month: "long", year: "numeric" });
}

function messageTimeLabel(value: string) {
  return new Date(value).toLocaleTimeString("fr-MA", { hour: "2-digit", minute: "2-digit" });
}

type ConversationGroupLabel = "Aujourd’hui" | "Cette semaine" | "Plus ancien";

function conversationGroup(value: string): ConversationGroupLabel {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Plus ancien";

  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startWeek = new Date(startToday);
  const daysSinceMonday = (startToday.getDay() + 6) % 7;
  startWeek.setDate(startToday.getDate() - daysSinceMonday);

  if (date >= startToday) return "Aujourd’hui";
  if (date >= startWeek) return "Cette semaine";
  return "Plus ancien";
}

function storedConversationIds(key: string) {
  if (typeof window === "undefined") return new Set<string>();
  try {
    return new Set<string>(JSON.parse(window.localStorage.getItem(key) ?? "[]"));
  } catch {
    return new Set<string>();
  }
}

export default function ChatInterface({
  mode = "page",
  onClose,
  expanded = false,
  dossierId,
  userName,
  initialPromptRequest,
}: {
  mode?: "page" | "dock" | "modal" | "floating";
  onClose?: () => void;
  expanded?: boolean;
  dossierId?: string;
  userName?: string | null;
  initialPromptRequest?: { id: number; prompt: string; attachments?: File[]; mentions?: ChatMention[] } | null;
}) {
  const isFloating = mode === "floating";
  const isDock = mode === "dock" || isFloating;
  const isModal = mode === "modal";
  const firstName = userName && !userName.includes("@") ? userName.trim().split(/\s+/)[0] : undefined;
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([WELCOME]);
  const isEmptyConversation = messages.length === 1;
  const showTopComposer = isEmptyConversation && !isDock;
  const [loading, setLoading] = useState(false);
  const [openingConversation, setOpeningConversation] = useState(false);
  const [conversationLoadError, setConversationLoadError] = useState(false);
  const [composerRevision, setComposerRevision] = useState(0);
  const [toolProgress, setToolProgress] = useState<Progress | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [conversationMenu, setConversationMenu] = useState<string | null>(null);
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  const [lockedIds, setLockedIds] = useState<Set<string>>(new Set());
  const [copiedConversationId, setCopiedConversationId] = useState<string | null>(null);
  const messagesViewportRef = useRef<HTMLDivElement>(null);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const followLatestRef = useRef(true);
  const previousScrollTopRef = useRef(0);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handledPromptRequestRef = useRef<number | null>(null);

  const loadConversations = useCallback(async () => {
    try {
      setConversations(await fetchChatConversations());
    } catch {
      // The chat remains usable when history cannot be loaded.
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setPinnedIds(storedConversationIds("mohasib-chat-pinned"));
      setLockedIds(storedConversationIds("mohasib-chat-locked"));
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!conversationMenu) return;
    const closeMenu = (event: MouseEvent) => {
      if (!(event.target as HTMLElement).closest("[data-conversation-menu]")) setConversationMenu(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConversationMenu(null);
    };
    document.addEventListener("mousedown", closeMenu);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeMenu);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [conversationMenu]);

  useEffect(() => {
    if (!historyOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setHistoryOpen(false);
      }
    };
    document.addEventListener("keydown", closeOnEscape, true);
    return () => document.removeEventListener("keydown", closeOnEscape, true);
  }, [historyOpen]);

  useEffect(() => {
    const viewport = messagesViewportRef.current;
    if (!viewport || !followLatestRef.current) return;
    // Scroll only this panel, and never pull someone away from older messages.
    viewport.scrollTop = showTopComposer ? 0 : viewport.scrollHeight;
    previousScrollTopRef.current = viewport.scrollTop;
  }, [expanded, loading, messages, showTopComposer, toolProgress]);

  useEffect(() => () => {
    if (typingTimerRef.current !== null) clearTimeout(typingTimerRef.current);
  }, []);

  const updateWorkflowAction = useCallback((action: WorkflowAction) => {
    setMessages((current) => {
      let replaced = false;
      const updated = current.map((message) => ({ ...message, actions: message.actions?.map((existing) => {
        if (existing.id === action.id) { replaced = true; return action; }
        if (existing.kind === action.kind && existing.status === "pending" && action.status === "pending") return { ...existing, status: "cancelled" as const };
        return existing;
      }) }));
      if (!replaced) {
        const last = updated.findLastIndex((message) => message.role === "assistant");
        if (last >= 0) updated[last] = { ...updated[last], actions: [...(updated[last].actions ?? []), action] };
      }
      return updated;
    });
  }, []);

  async function openConversation(id: string) {
    if (loading || openingConversation) return;
    setOpeningConversation(true);
    setConversationLoadError(false);
    setHistoryOpen(false);
    try {
      const response = await fetch(`/api/chat/history?id=${encodeURIComponent(id)}${dossierId ? `&dossier_id=${encodeURIComponent(dossierId)}` : ""}`);
      if (!response.ok) throw new Error();
      const json = await response.json();
      followLatestRef.current = true;
      setShowJumpToLatest(false);
      setActiveId(id);
      setMessages([WELCOME, ...(json.messages ?? [])]);
    } catch {
      setConversationLoadError(true);
    } finally {
      setOpeningConversation(false);
    }
  }

  function newConversation() {
    followLatestRef.current = true;
    setShowJumpToLatest(false);
    setConversationLoadError(false);
    setActiveId(null);
    setMessages([WELCOME]);
    setHistoryOpen(false);
    setComposerRevision(current => current + 1);
  }

  async function deleteConversation(id: string, event: React.MouseEvent) {
    event.stopPropagation();
    const response = await fetch(`/api/chat/history?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!response.ok) return;
    if (activeId === id) newConversation();
    setConversations((current) => current.filter((conversation) => conversation.id !== id));
    setPinnedIds((current) => {
      const next = new Set(current);
      next.delete(id);
      persistIds("mohasib-chat-pinned", next);
      return next;
    });
    setLockedIds((current) => {
      const next = new Set(current);
      next.delete(id);
      persistIds("mohasib-chat-locked", next);
      return next;
    });
  }

  function persistIds(key: string, ids: Set<string>) {
    window.localStorage.setItem(key, JSON.stringify([...ids]));
  }

  function togglePinned(id: string) {
    setPinnedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      persistIds("mohasib-chat-pinned", next);
      return next;
    });
  }

  function toggleLocked(id: string) {
    setLockedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      persistIds("mohasib-chat-locked", next);
      return next;
    });
    setConversationMenu(null);
  }

  async function renameConversation(conversation: ChatConversation) {
    const title = window.prompt("Renommer la conversation", conversation.title)?.trim();
    setConversationMenu(null);
    if (!title || title === conversation.title) return;
    const response = await fetch("/api/chat/history", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: conversation.id, title }),
    });
    if (!response.ok) return;
    const payload = await response.json();
    setConversations((current) => current.map((item) => item.id === conversation.id ? { ...item, title: payload.title } : item));
  }

  async function shareConversation(conversation: ChatConversation) {
    const response = await fetch(`/api/chat/history?id=${encodeURIComponent(conversation.id)}`);
    if (!response.ok) return;
    const payload = await response.json() as { messages?: Message[] };
    const text = (payload.messages ?? [])
      .map((message) => `${message.role === "user" ? "Vous" : "Assistant Mohasib"}\n${message.content}`)
      .join("\n\n");
    try {
      if (navigator.share) await navigator.share({ title: conversation.title, text });
      else await navigator.clipboard.writeText(text);
      setCopiedConversationId(conversation.id);
      window.setTimeout(() => {
        setCopiedConversationId((current) => current === conversation.id ? null : current);
        setConversationMenu(null);
      }, 900);
    } catch {
      // Closing the native share sheet is not an error that needs UI treatment.
    }
  }

  const filteredConversations = conversations.filter((conversation) =>
    conversation.title.toLocaleLowerCase("fr").includes(historyQuery.trim().toLocaleLowerCase("fr")),
  );
  const groupedConversations = [
    {
      label: "Épinglées",
      conversations: filteredConversations.filter((conversation) => pinnedIds.has(conversation.id)),
    },
    ...(["Aujourd’hui", "Cette semaine", "Plus ancien"] as const).map((label) => ({
      label,
      conversations: filteredConversations.filter(
        (conversation) => !pinnedIds.has(conversation.id) && conversationGroup(conversation.updated_at) === label,
      ),
    })),
  ]
    .filter((group) => group.conversations.length > 0);

  const send = useCallback(async (content: string, attachments: File[] = [], selectedMentions: ChatMention[] = []) => {
    const cleanContent = content.trim();
    if (!cleanContent || loading || openingConversation || Boolean(activeId && lockedIds.has(activeId))) return;

    const attachmentNames = attachments.map((file) => file.name.trim()).filter(Boolean);
    const displayContent = attachmentNames.length
      ? `${cleanContent}\n\nFichiers joints :\n${attachmentNames.map((name) => `- ${name}`).join("\n")}`
      : cleanContent;
    const requestId = crypto.randomUUID();
    const sentAt = new Date().toISOString();
    const userMessage: Message = { role: "user", content: displayContent, created_at: sentAt };
    const apiHistory = [...messages.slice(1), userMessage].map(({ role, content }) => ({ role, content }));
    followLatestRef.current = true;
    setShowJumpToLatest(false);
    setMessages((current) => [...current, userMessage, { role: "assistant", content: "", created_at: sentAt }]);
    setLoading(true);
    setToolProgress({ id: "request", tool: "response", state: "running", label: "Analyse de votre demande…" });

    let pendingText = "";
    let receivedText = "";
    let streamFinished = false;
    let streamStarted = false;
    let sawDone = false;
    let receivedNotice = false;
    const knownOutcomes: ToolOutcome[] = [];
    let resolveTyping: () => void = () => {};
    const typingFinished = new Promise<void>((resolve) => {
      resolveTyping = resolve;
    });

    const revealText = () => {
      typingTimerRef.current = null;

      if (pendingText.length > 0) {
        const charactersPerTick = pendingText.length > 240 ? 12 : pendingText.length > 80 ? 6 : 2;
        const visibleText = pendingText.slice(0, charactersPerTick);
        pendingText = pendingText.slice(charactersPerTick);

        setMessages((current) => {
          const updated = [...current];
          const last = updated.length - 1;
          updated[last] = { ...updated[last], role: "assistant", content: updated[last].content + visibleText };
          return updated;
        });
      }

      if (pendingText.length > 0) {
        typingTimerRef.current = setTimeout(revealText, 24);
      } else if (streamFinished) {
        resolveTyping();
      }
    };

    const queueText = (text: string) => {
      receivedText += text;
      pendingText += text;
      if (typingTimerRef.current === null) typingTimerRef.current = setTimeout(revealText, 24);
    };

    try {
      const response = attachments.length
        ? await (() => {
            const form = new FormData();
            form.set("messages", JSON.stringify(apiHistory));
            form.set("request_id", requestId);
            if (activeId) form.set("conversation_id", activeId);
            if (dossierId) form.set("dossier_id", dossierId);
            form.set("mentions", JSON.stringify(selectedMentions.map(({ id, kind }) => ({ id, kind }))));
            attachments.forEach((file) => form.append("files", file));
            return fetch("/api/chat", { method: "POST", body: form });
          })()
        : await fetch("/api/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ request_id: requestId, messages: apiHistory, conversation_id: activeId, dossier_id: dossierId, mentions: selectedMentions.map(({ id, kind }) => ({ id, kind })) }),
          });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.message || payload?.error || (response.status === 401 ? "Reconnectez-vous pour poursuivre la conversation." : response.status === 403 ? "Vous n’avez pas accès à cette demande dans cet espace." : response.status === 429 ? "La limite de demandes est atteinte. Réessayez plus tard." : "La réponse n’a pas pu démarrer. Réessayez dans quelques instants."));
      }
      streamStarted = true;
      if (!response.body) throw new Error("Le service est momentanément indisponible. Veuillez réessayer dans quelques instants.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      const events = createChatStreamDecoder();
      const applyEvents = (chunk: string, final = false) => {
        for (const event of events.push(chunk, final)) {
          if (event.done) { sawDone = true; continue; }
          if (event.conversation_id) setActiveId(event.conversation_id);
          if (event.progress) {
            setToolProgress(event.progress);
            if (event.progress.state !== "running") knownOutcomes.push(event.progress);
          }
          if (event.text) queueText(event.text);
          if (event.action) updateWorkflowAction(event.action);
          if (event.notice) {
            receivedNotice = true;
            queueText(event.notice.append_text ?? formatTurnNotice(event.notice, receivedText));
          }
          if (event.error) {
            receivedNotice = true;
            queueText(formatTurnNotice(turnNotice("model_error", knownOutcomes), receivedText));
          }
        }
      };
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        applyEvents(decoder.decode(value, { stream: true }));
      }
      applyEvents(decoder.decode(), true);
      if (!sawDone && !receivedNotice) throw new Error("La connexion a été interrompue avant la fin de la réponse.");

      streamFinished = true;
      if (typingTimerRef.current === null) {
        if (pendingText.length > 0) {
          typingTimerRef.current = setTimeout(revealText, 24);
        } else {
          resolveTyping();
        }
      }
      await typingFinished;
      setMessages((current) => {
        const updated = [...current];
        const last = updated.length - 1;
        if (last >= 0 && updated[last].role === "assistant") {
          updated[last] = { ...updated[last], created_at: new Date().toISOString() };
        }
        return updated;
      });
      void loadConversations();
    } catch (error) {
      if (typingTimerRef.current !== null) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
      const bufferedText = pendingText;
      pendingText = "";
      streamFinished = true;
      resolveTyping();
      setMessages((current) => {
        const updated = [...current];
        const last = updated.length - 1;
        const existing = updated[last]?.content ?? "";
        const content = !streamStarted
          ? (error instanceof Error ? error.message : "La réponse n’a pas pu démarrer.")
          : preserveInterruptedReply(existing, bufferedText, receivedNotice, knownOutcomes);
        updated[last] = { ...updated[last], role: "assistant", content, created_at: new Date().toISOString() };
        return updated;
      });
      void loadConversations();
    } finally {
      setToolProgress(null);
      setLoading(false);
    }
  }, [activeId, dossierId, loadConversations, loading, lockedIds, messages, openingConversation, updateWorkflowAction]);

  useEffect(() => {
    if (!initialPromptRequest || handledPromptRequestRef.current === initialPromptRequest.id) return;
    handledPromptRequestRef.current = initialPromptRequest.id;
    void send(initialPromptRequest.prompt, initialPromptRequest.attachments, initialPromptRequest.mentions);
  }, [initialPromptRequest, send]);

  function jumpToLatest() {
    const viewport = messagesViewportRef.current;
    if (!viewport) return;
    viewport.focus({ preventScroll: true });
    followLatestRef.current = true;
    viewport.scrollTop = viewport.scrollHeight;
    previousScrollTopRef.current = viewport.scrollTop;
    setShowJumpToLatest(false);
  }

  const historySearch = (
    <HStack as="label" vAlign="center" gap={isFloating ? 3 : 2} paddingInline={isFloating ? 3 : 2}
      className={`min-w-0 rounded-md border ${isFloating
        ? "h-10 border-transparent text-astryx-text focus-within:border-white focus-within:ring-1 focus-within:ring-workspace-accent"
        : "flex-1 border-astryx-border bg-cream text-astryx-secondary focus-within:border-workspace-accent"}`}>
      <Text className="sr-only">Rechercher dans l’historique</Text>
      {isFloating ? <Icon icon={Search} size="sm" /> : <Search size={14} className="shrink-0" aria-hidden="true" />}
      <input type="search" value={historyQuery} onChange={event => setHistoryQuery(event.target.value)}
        placeholder={isFloating ? "Rechercher" : "Rechercher…"}
        className={`min-w-0 flex-1 bg-transparent text-sm text-astryx-text outline-none ${isFloating ? "h-full placeholder:text-astryx-text" : "h-8"}`} />
    </HStack>
  );

  const newConversationButton = (
    <Button onClick={newConversation} variant={isFloating ? "ghost" : "primary"} label="Nouvelle conversation"
      size={isFloating ? "md" : "sm"} width={isFloating ? "100%" : undefined}
      aria-current={isFloating && !activeId && isEmptyConversation && !openingConversation ? "true" : undefined}
      className={isFloating ? `${styles.historyNewButton} !h-10 !justify-start !gap-3 !px-3` : undefined}
      icon={isFloating ? <Icon icon={Plus} size="sm" /> : <Plus size={14} />}>
      Nouveau
    </Button>
  );

  const historyPanel = (
    <VStack as="aside" height="100%" width="100%" paddingBlock={isFloating ? 4 : undefined} paddingInline={isFloating ? 2 : undefined}
      className={`shrink-0 overflow-hidden ${isDock && !isFloating ? "border-r border-astryx-border bg-cream-dark" : ""}`} aria-label="Historique des conversations">
      <VStack gap={2} paddingInline={isFloating ? undefined : 4} paddingBlockStart={isFloating ? 0 : 3} paddingBlockEnd={3}
        className="shrink-0 border-b border-astryx-border">
        {!isFloating && (
          <HStack gap={2} vAlign="center" hAlign="between">
            <Heading level={6} accessibilityLevel={2}>Historique</Heading>
            <Button label="Fermer l’historique" icon={<X size={14} />} isIconOnly size="sm" variant="ghost"
              className={isModal ? "md:hidden" : undefined} onClick={() => setHistoryOpen(false)} />
          </HStack>
        )}
        {isFloating ? (
          <VStack gap={1}>
            {newConversationButton}
            {historySearch}
          </VStack>
        ) : (
          <HStack gap={2} vAlign="center">
            {historySearch}
            {newConversationButton}
          </HStack>
        )}
      </VStack>
      <div className={`min-h-0 flex-1 overflow-y-auto ${isFloating ? "overscroll-y-none pt-2" : "p-2"}`}>
        {historyLoading ? (
          <div className="space-y-2 p-2" aria-label="Chargement de l’historique">
            {[0, 1, 2].map((item) => <div key={item} className="h-12 animate-pulse bg-black/[0.04]" />)}
          </div>
        ) : conversations.length === 0 ? (
          <div className="px-3 py-8 text-center text-[13.5px] font-medium text-[#9CA3AF]">
            <MessageSquare size={18} className="mx-auto mb-2 text-[#C8CBD0]" />
            <p className="font-medium text-[#737986]">Aucune conversation</p>
            <p className="mt-1 leading-5">Vos échanges apparaîtront ici.</p>
          </div>
        ) : filteredConversations.length === 0 ? (
          <div className="px-3 py-8 text-center text-[13.5px] font-medium leading-5 text-[#8B9099]">
            Aucun résultat pour « {historyQuery.trim()} »
          </div>
        ) : (
          groupedConversations.map((group) => (
            <section key={group.label} className={isFloating ? "mb-2 last:mb-0" : "mb-2"} aria-label={group.label}>
              <h2 className="px-3 pb-1 pt-0.5 text-[11.5px] font-medium uppercase tracking-[0.08em] text-[#8B929D]">
                {group.label}
              </h2>
              {group.conversations.map((conversation) => (
                <div
                  key={conversation.id}
                  data-menu-open={conversationMenu === conversation.id || undefined}
                  className={`${styles.historyRow} group relative mx-0 flex min-h-8 w-full items-center rounded-[8px] border text-left transition-colors ${isFloating ? "px-3" : "px-2"} ${
                    activeId === conversation.id
                      ? "border-black/[0.10] bg-[var(--action-background)] text-[#1A1A2E]"
                      : "border-transparent text-[#525866] hover:border-black/[0.08] hover:bg-[var(--action-background)] hover:text-[#1A1A2E]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void openConversation(conversation.id)}
                    title={conversation.title}
                    aria-current={activeId === conversation.id ? "true" : undefined}
                    className={`min-w-0 flex-1 whitespace-normal break-words py-2 text-left text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold ${isFloating ? "" : "px-1"}`}
                  >
                    {conversation.title}
                  </button>
                  <div className={styles.historyActions}>
                    <button
                      type="button"
                      onClick={() => togglePinned(conversation.id)}
                      className={`flex h-7 w-7 flex-shrink-0 items-center justify-center transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold ${pinnedIds.has(conversation.id) ? "text-gold" : "text-[#A0A5AE] hover:bg-[var(--action-background)] hover:text-[#525866]"}`}
                      aria-label={pinnedIds.has(conversation.id) ? `Désépingler ${conversation.title}` : `Épingler ${conversation.title}`}
                      aria-pressed={pinnedIds.has(conversation.id)}
                    >
                      <Pin size={12} fill={pinnedIds.has(conversation.id) ? "currentColor" : "none"} />
                    </button>
                    <div className="relative" data-conversation-menu>
                      <button
                        type="button"
                        onClick={() => setConversationMenu((current) => current === conversation.id ? null : conversation.id)}
                        className="flex h-7 w-7 flex-shrink-0 items-center justify-center text-[#A0A5AE] transition-colors hover:bg-[var(--action-background)] hover:text-[#525866] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
                        aria-label={`Autres options pour ${conversation.title}`}
                        aria-expanded={conversationMenu === conversation.id}
                      >
                        <MoreHorizontal size={14} />
                      </button>
                      {conversationMenu === conversation.id && (
                        <div className="absolute right-0 top-8 z-30 w-44 border border-black/[0.10] bg-white p-1.5 text-[13.5px] font-medium text-[#252B38] shadow-[0_12px_30px_rgba(13,21,38,0.16)]" role="menu">
                          <button type="button" onClick={() => void renameConversation(conversation)} className="flex h-9 w-full items-center gap-2.5 px-2.5 text-left hover:bg-[#F4F3ED] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold" role="menuitem"><Pencil size={14} />Renommer</button>
                          <button type="button" onClick={() => { togglePinned(conversation.id); setConversationMenu(null); }} className="flex h-9 w-full items-center gap-2.5 px-2.5 text-left hover:bg-[#F4F3ED] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold" role="menuitem"><Pin size={14} />{pinnedIds.has(conversation.id) ? "Désépingler" : "Épingler"}</button>
                          <button type="button" onClick={() => toggleLocked(conversation.id)} className="flex h-9 w-full items-center gap-2.5 px-2.5 text-left hover:bg-[#F4F3ED] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold" role="menuitem"><LockKeyhole size={14} />{lockedIds.has(conversation.id) ? "Déverrouiller" : "Verrouiller le chat"}</button>
                          <button type="button" onClick={() => void shareConversation(conversation)} className="flex h-9 w-full items-center gap-2.5 px-2.5 text-left hover:bg-[#F4F3ED] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold" role="menuitem">{copiedConversationId === conversation.id ? <Check size={14} /> : <Share2 size={14} />}{copiedConversationId === conversation.id ? "Lien copié" : "Partager"}</button>
                          <div className="my-1 border-t border-black/[0.08]" />
                          <button type="button" onClick={(event) => { setConversationMenu(null); void deleteConversation(conversation.id, event); }} className="flex h-9 w-full items-center gap-2.5 px-2.5 text-left text-red-600 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500" role="menuitem"><Trash2 size={14} />Supprimer</button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </section>
          ))
        )}
      </div>
    </VStack>
  );

  const conversationMessages = isEmptyConversation ? [] : messages.slice(1);
  const activeConversationLocked = Boolean(activeId && lockedIds.has(activeId));
  const isFloatingConversation = isFloating && (!isEmptyConversation || Boolean(activeId) || openingConversation);
  const showSplitHistory = isFloating && expanded;
  const showExpandedWelcome = showSplitHistory && !isFloatingConversation;
  const showExpandedConversation = showSplitHistory && isFloatingConversation;
  const showFloatingHistory = isFloating && historyOpen && !showSplitHistory;
  const scrollConversationToolbar = isFloatingConversation && !showFloatingHistory;
  const historyNavigationLabel = showFloatingHistory ? "Revenir à l’accueil du chat"
    : isFloatingConversation ? "Revenir à l’historique" : "Ouvrir l’historique";

  const dockToolbar = (
    <HStack as="header" gap={1} paddingInline={isFloating ? undefined : 4}
      paddingBlock={isFloating ? 2 : 1} paddingBlockStart={isFloating ? 6 : undefined} vAlign="center" hAlign="end"
      className={`shrink-0 ${isFloating ? `floating-chat-toolbar ${floatingChatInsets}` : "border-b border-astryx-border"}`}>
      {!showSplitHistory && (
        <Button label={historyNavigationLabel}
          tooltip={historyNavigationLabel}
          isIconOnly variant="ghost" size="sm"
          className={isFloating ? "floating-chat-toolbar-control me-auto" : undefined}
          isDisabled={loading || openingConversation}
          icon={<Icon icon={isFloatingConversation || showFloatingHistory ? ArrowLeft : isFloating ? Menu : History} size={isFloating ? "md" : "sm"} />}
          aria-expanded={showFloatingHistory ? undefined : historyOpen}
          onClick={showFloatingHistory ? newConversation : () => setHistoryOpen(true)} />
      )}
      {onClose && (
        <Button label="Fermer Mohasib Agent" tooltip="Fermer" isIconOnly variant="ghost" size="sm"
          className="floating-chat-toolbar-control shrink-0" width="var(--spacing-6)"
          icon={<Icon icon={PanelCloseIcon} size="sm" />} onClick={onClose} />
      )}
    </HStack>
  );

  const composer = (isFloating || !isEmptyConversation) && (
    <VStack className={isFloating
      ? `shrink-0 ${isFloatingConversation ? `${styles.floatingConversationFooter} pointer-events-none sticky bottom-0 z-40` : "pb-6"} ${showExpandedConversation ? `${styles.splitConversationBody} ${floatingMessageInsets}` : floatingChatInsets} ${showExpandedWelcome ? `mb-auto ${styles.splitConversationStandardWidth}` : ""}`
      : "flex-shrink-0 bg-[#FFFFFF] px-3 pb-3 pt-2 sm:px-5 sm:pb-4"}>
      {isFloatingConversation && showJumpToLatest && (
        <HStack hAlign="center" className="pointer-events-none absolute inset-x-0 bottom-full pb-2">
          <Button label="Revenir au dernier message" variant="secondary" size="sm" onClick={jumpToLatest}
            icon={<Icon icon={ArrowDown} size="sm" />} className="pointer-events-auto" />
        </HStack>
      )}
      <VStack gap={2} data-in-conversation={isFloatingConversation || undefined}
        className={isFloating ? `${styles.floatingComposer} w-full ${isFloatingConversation ? "pointer-events-auto" : ""} [&>section>form]:px-2` : "chat-content-column"}>
        <DashboardAssistantBox
          key={isFloating ? composerRevision : undefined}
          compact={!isDock || isFloatingConversation}
          chatPanel={isDock}
          squareSendButton={isDock}
          disabled={loading || openingConversation || activeConversationLocked}
          dossierId={dossierId}
          inputId={isFloating ? floatingPromptId : "mohasib-chat-input"}
          placeholder={activeConversationLocked ? "Cette conversation est verrouillée" : "Votre demande… Tapez @ pour sélectionner une donnée"}
          onSubmit={(prompt, attachments, selectedMentions) => void send(prompt, attachments, selectedMentions)}
        />
      </VStack>
    </VStack>
  );

  return (
    <div className={`${styles.chat} relative flex h-full min-h-0 w-full min-w-0 overflow-hidden ${isModal ? "bg-white" : ""}`}>
      {showSplitHistory && (
        <VStack className="w-72 min-w-64 border-e border-astryx-border">
          {historyPanel}
        </VStack>
      )}
      {isModal && (
        <div className="hidden h-full w-[320px] flex-shrink-0 border-r border-black/[0.08] md:block">
          {historyPanel}
        </div>
      )}

      {historyOpen && !isFloating && (
        <>
          <button
            type="button"
            className={isDock ? "absolute inset-0 z-20 bg-black/20" : "fixed inset-0 z-[90] bg-black/25 backdrop-blur-[1px]"}
            onClick={() => setHistoryOpen(false)}
            aria-label="Fermer l’historique"
          />
          <VStack className={isDock ? "absolute inset-y-0 right-0 z-30 w-full" : `fixed inset-y-0 left-0 z-[100] w-[min(88vw,360px)] ${isModal ? "border-r border-black/[0.08]" : "p-3"}`}>{historyPanel}</VStack>
        </>
      )}

      <VStack className={`min-h-0 flex-1 ${showSplitHistory ? styles.splitConversation : "min-w-0"}`}>
      {isFloating && !scrollConversationToolbar && dockToolbar}
      <div className={`min-w-0 ${showExpandedWelcome ? "" : "overflow-hidden"} ${isFloating ? "relative min-h-0 flex-1" : isDock || isModal ? "flex-1" : "flex-1 p-2 md:p-3"} ${showExpandedWelcome ? styles.splitConversationStandardWidth : ""}`}>
      {showFloatingHistory && <VStack className="absolute inset-0 z-30">{historyPanel}</VStack>}
      <section className={`relative flex h-full min-w-0 flex-1 flex-col ${isFloating ? (showFloatingHistory ? "invisible" : "") : "bg-[#FFFFFF]"} ${isDock || isModal ? "" : "overflow-hidden rounded-[8px]"}`}>
        {isModal && onClose && (
          <button
            type="button"
            onClick={onClose}
            className="absolute right-3 top-3 z-20 flex h-9 w-9 items-center justify-center bg-white text-[#777E8B] shadow-[0_2px_10px_rgba(17,22,33,0.10)] transition-colors hover:bg-[#F4F3ED] hover:text-[#1A1A2E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold"
            aria-label="Fermer Assistant Mohasib"
          >
            <X size={15} />
          </button>
        )}
        {isDock && !isFloating && dockToolbar}

        <div
          ref={messagesViewportRef}
          tabIndex={-1}
          className={`relative flex min-h-0 flex-col overflow-y-auto ${showExpandedWelcome ? "mt-auto flex-initial" : "flex-1"} ${isFloating
            ? `overscroll-y-none ${isFloatingConversation ? styles.floatingConversationViewport : ""} ${scrollConversationToolbar ? "" : `py-4 ${floatingMessageInsets}`}`
            : `bg-[#FFFFFF] px-3 sm:px-5 ${showTopComposer ? "pb-5 pt-[52px]" : "py-5 sm:py-8"}`}`}
          onWheel={(event) => {
            if (event.deltaY < 0) followLatestRef.current = false;
          }}
          onScroll={(event) => {
            const viewport = event.currentTarget;
            const atLatest = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 4;
            if (atLatest) {
              followLatestRef.current = true;
            } else if (viewport.scrollTop < previousScrollTopRef.current - 1) {
              followLatestRef.current = false;
            }
            setShowJumpToLatest(!atLatest && !followLatestRef.current);
            previousScrollTopRef.current = viewport.scrollTop;
          }}
        >
          {scrollConversationToolbar && dockToolbar}
          {!isDock && (
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className={`absolute left-3 top-3 z-10 h-9 w-9 items-center justify-center bg-white text-[#777E8B] shadow-[0_2px_10px_rgba(17,22,33,0.10)] transition-colors hover:bg-[#F4F3ED] hover:text-[#1A1A2E] focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold ${isModal ? "flex md:hidden" : "flex"}`}
              aria-label="Ouvrir l’historique"
            >
              <History size={16} />
            </button>
          )}
          <VStack role="log" aria-label="Messages de la conversation" aria-live="polite"
            className={`flex-1 ${isFloating
            ? `gap-3 ${scrollConversationToolbar ? `py-4 ${floatingMessageInsets}` : ""} ${showExpandedConversation ? styles.splitConversationBody : "w-full"}`
            : `${showTopComposer ? "w-full max-w-[720px]" : "chat-content-column"} ${isEmptyConversation && !showTopComposer ? "justify-center" : "gap-6"}`}`}>
            {openingConversation && <Text type="supporting" role="status">Chargement de la conversation…</Text>}
            {conversationLoadError && <Text type="supporting" role="status">Impossible d’ouvrir cette conversation.</Text>}
            {isFloating && isEmptyConversation && (
              <VStack gap={3} className="my-auto shrink-0">
                <VStack gap={1}>
                  <Text as="p" display="block" type="display-3" weight="semibold" className={styles.floatingGreeting}>
                    {firstName ? `Bonjour, ${firstName}` : "Bonjour"}
                  </Text>
                  <Heading level={2} type="display-3" weight="semibold" color="secondary">
                    Comment vous aider aujourd’hui ?
                  </Heading>
                </VStack>
                <HStack as="section" aria-label="Suggestions rapides" gap={2} wrap="wrap">
                  {floatingQuickPrompts.map(({ label, prompt, icon }) => (
                    <Button key={label} label={label} variant="secondary" size="sm" className={styles.floatingQuickAction}
                      icon={<Icon icon={icon} size="sm" aria-hidden="true" />}
                      onClick={() => fillAssistantPrompt(prompt, floatingPromptId)} />
                  ))}
                </HStack>
              </VStack>
            )}
            {!isFloating && isEmptyConversation && (
              <div dir={showTopComposer ? "ltr" : undefined} className={`flex w-full flex-col [&>section]:mb-0 ${showTopComposer ? "gap-3" : "gap-5"}`}>
                <DashboardGreeting firstName={firstName} editorial alignStart={showTopComposer} />
                <DashboardAssistantBox
                  compact={showTopComposer}
                  disabled={openingConversation}
                  dossierId={dossierId}
                  inputId={isDock ? "dock-assistant-prompt" : "page-assistant-prompt"}
                  onSubmit={(prompt, attachments, selectedMentions) => void send(prompt, attachments, selectedMentions)}
                />
              </div>
            )}

            {conversationMessages.map((message, index) => {
              const dayKey = messageDayKey(message.created_at);
              const previousDayKey = messageDayKey(conversationMessages[index - 1]?.created_at);
              const showDay = Boolean(message.created_at && dayKey && dayKey !== previousDayKey);

              return (
                <Fragment key={`${message.role}-${index}`}>
                  {showDay && message.created_at && (
                    <div className="flex items-center gap-3 py-1" aria-label={`Messages du ${messageDayLabel(message.created_at)}`}>
                      <span className="h-px flex-1 bg-black/[0.07]" />
                      <span className="text-[10px] font-medium text-[#9297A0]">{messageDayLabel(message.created_at)}</span>
                      <span className="h-px flex-1 bg-black/[0.07]" />
                    </div>
                  )}
                  <div className={message.role === "user" ? "max-w-[86%] self-end" : "w-full min-w-0 max-w-full self-start overflow-hidden"}>
                    <div
                      className={`min-w-0 text-[14px] font-normal leading-[1.5] ${
                        message.role === "assistant"
                          ? isFloating ? "py-1 text-astryx-text" : "px-1 py-1 text-[#303644]"
                          : isFloating ? `chat-message-bubble ${styles.floatingUserMessage} px-3 py-2` : "chat-message-bubble bg-[#F1F1EE] px-4 py-3 text-[#242936]"
                      }`}
                    >
                      {loading && message.role === "assistant" && index === conversationMessages.length - 1 && toolProgress && <ToolProgress progress={toolProgress} />}
                      {!message.content && !message.actions?.length && !(loading && message.role === "assistant" && index === conversationMessages.length - 1 && toolProgress) ? (
                        <span className="flex items-center gap-1 py-1">
                          <span className="dot" />
                          <span className="dot" />
                          <span className="dot" />
                        </span>
                      ) : (
                        <>
                          {message.role === "assistant"
                            ? <div className={styles.output}><AssistantMessage content={message.content} /></div>
                            : <p className={`${styles.output} whitespace-pre-wrap break-words [overflow-wrap:anywhere]`}>{message.content}</p>}
                          {message.role === "assistant" && message.actions?.map((action) => <WorkflowCard key={action.id} action={action} disabled={loading} onChange={updateWorkflowAction} />)}
                          {loading && message.role === "assistant" && index === conversationMessages.length - 1 && (
                            <span
                              className="ml-0.5 inline-block h-[1em] w-[2px] animate-pulse bg-gold align-[-2px]"
                              aria-hidden="true"
                            />
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </Fragment>
              );
            })}

            {!loading && conversationMessages.at(-1)?.created_at && (
              <p className="self-center text-[9.5px] text-[#A0A5AE]">
                Dernière activité · {messageDayLabel(conversationMessages.at(-1)!.created_at!)} à {messageTimeLabel(conversationMessages.at(-1)!.created_at!)}
              </p>
            )}

          </VStack>
          {isFloatingConversation && composer}
        </div>

        {!isFloatingConversation && composer}
      </section>
      </div>
      </VStack>
    </div>
  );
}
