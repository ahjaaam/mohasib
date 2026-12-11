"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Building2, FileText, Landmark, Loader2, ReceiptText, UserRound, WalletCards } from "lucide-react";
import { findMentionTrigger, inlineMentionSegments, insertMention, type MentionTrigger } from "@/lib/chat-mentions";
import type { ChatMention, GlobalSearchKind, GlobalSearchResult } from "@/lib/global-search";
import { editorCaret, editorText, insertEditorText, renderEditor, setEditorCaret } from "./mention-editor";

const CACHE_TTL = 2 * 60_000;
const mentionCache = new Map<string, { savedAt: number; results: GlobalSearchResult[] }>();
const mentionRequests = new Map<string, Promise<GlobalSearchResult[]>>();

function mentionCacheKey(query: string, dossierId?: string, fast = false) {
  return `${dossierId ?? "business"}:${fast ? "fast" : "all"}:${query.trim().toLocaleLowerCase("fr")}`;
}

function cachedMentionResults(query: string, dossierId?: string, fast = false) {
  const cached = mentionCache.get(mentionCacheKey(query, dossierId, fast));
  if (!cached || Date.now() - cached.savedAt > CACHE_TTL) return null;
  return cached.results;
}

async function loadMentionResults(query: string, dossierId?: string, fast = false) {
  const key = mentionCacheKey(query, dossierId, fast);
  const cached = cachedMentionResults(query, dossierId, fast);
  if (cached) return cached;
  const pending = mentionRequests.get(key);
  if (pending) return pending;

  const params = new URLSearchParams({ q: query });
  if (dossierId) params.set("dossier_id", dossierId);
  if (fast) params.set("fast", "1");
  const request = fetch(`/api/chat/mentions?${params.toString()}`, { cache: "no-store" })
    .then(async (response) => {
      if (!response.ok) throw new Error("Mention search failed");
      const payload = await response.json() as { results?: GlobalSearchResult[] };
      const results = Array.isArray(payload.results) ? payload.results : [];
      mentionCache.set(key, { savedAt: Date.now(), results });
      return results;
    })
    .finally(() => mentionRequests.delete(key));
  mentionRequests.set(key, request);
  return request;
}

function normalizeSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr").trim();
}

const KIND_META: Record<GlobalSearchKind, { label: string; icon: LucideIcon }> = {
  client: { label: "Clients", icon: UserRound },
  invoice: { label: "Factures", icon: ReceiptText },
  supplier: { label: "Fournisseurs", icon: Building2 },
  transaction: { label: "Transactions", icon: WalletCards },
  document: { label: "Documents", icon: FileText },
  dossier: { label: "Dossiers", icon: Landmark },
};

export default function MentionTextarea({
  id,
  value,
  onChange,
  mentions,
  onMentionsChange,
  dossierId,
  disabled,
  placeholder,
  rows = 1,
  className,
  onKeyDown,
  inputRef,
  mentionPickerRequest,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  mentions: ChatMention[];
  onMentionsChange: (mentions: ChatMention[]) => void;
  dossierId?: string;
  disabled?: boolean;
  placeholder?: string;
  rows?: number;
  className?: string;
  onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void;
  inputRef?: React.RefObject<HTMLDivElement | null>;
  mentionPickerRequest?: number;
}) {
  const localRef = useRef<HTMLDivElement>(null);
  const knownMentions = useRef(new Map<string, ChatMention>());
  useImperativeHandle(inputRef, () => localRef.current!, []);
  useLayoutEffect(() => {
    for (const mention of mentions) knownMentions.current.set(`${mention.kind}:${mention.id}`, mention);
    const editor = localRef.current;
    if (!editor || editorText(editor) === value) return;
    const focused = document.activeElement === editor;
    const caret = editorCaret(editor);
    renderEditor(editor, value, mentions);
    if (focused) setEditorCaret(editor, Math.min(caret, value.length));
  }, [value, mentions]);
  const [trigger, setTrigger] = useState<MentionTrigger | null>(null);
  const [results, setResults] = useState<GlobalSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dropDirection, setDropDirection] = useState<"up" | "down">("up");
  const handledPickerRequest = useRef<number | null>(null);
  const mentionQuery = trigger?.query ?? null;

  const groupedResults = useMemo(() => {
    const groups = new Map<GlobalSearchKind, GlobalSearchResult[]>();
    for (const result of results) {
      groups.set(result.kind, [...(groups.get(result.kind) ?? []), result]);
    }
    return [...groups.entries()];
  }, [results]);

  useEffect(() => {
    if (mentionQuery === null) {
      setResults([]);
      setLoading(false);
      setFailed(false);
      return;
    }

    let active = true;
    const exactCache = cachedMentionResults(mentionQuery, dossierId);
    if (exactCache) {
      setResults(exactCache);
      setActiveIndex(0);
      setLoading(false);
      setFailed(false);
      return;
    }

    const initialResults = cachedMentionResults("", dossierId) ?? cachedMentionResults("", dossierId, true);
    let hasUsableResults = Boolean(initialResults?.length);
    if (initialResults && mentionQuery) {
      const normalizedQuery = normalizeSearch(mentionQuery);
      setResults(initialResults.filter((result) => normalizeSearch(`${result.label} ${result.description}`).includes(normalizedQuery)));
    }
    const timeout = window.setTimeout(async () => {
      setLoading(true);
      setFailed(false);
      try {
        const fastResults = await loadMentionResults(mentionQuery, dossierId, true);
        if (!active) return;
        setResults(fastResults);
        hasUsableResults = fastResults.length > 0;
        setActiveIndex(0);
        setLoading(false);

        const nextResults = await loadMentionResults(mentionQuery, dossierId);
        if (!active) return;
        setResults(nextResults);
      } catch {
        if (!active) return;
        if (!hasUsableResults) setResults([]);
        setFailed(!hasUsableResults);
      } finally {
        if (active) setLoading(false);
      }
    }, mentionQuery ? 60 : 0);

    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [dossierId, mentionQuery]);

  const updateTrigger = useCallback((nextValue: string, caret: number | null) => {
    let nextTrigger = findMentionTrigger(nextValue, caret ?? nextValue.length);
    if (nextTrigger) {
      let offset = 0;
      for (const segment of inlineMentionSegments(nextValue, mentions)) {
        if (segment.mention && nextTrigger.start >= offset && nextTrigger.start < offset + segment.text.length) {
          nextTrigger = null;
          break;
        }
        offset += segment.text.length;
      }
    }
    if (nextTrigger && localRef.current) {
      const rect = localRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      setDropDirection(spaceBelow >= 260 || spaceBelow >= rect.top ? "down" : "up");
    }
    setTrigger(nextTrigger);
  }, [mentions]);

  useEffect(() => {
    if (!mentionPickerRequest || handledPickerRequest.current === mentionPickerRequest) return;
    handledPickerRequest.current = mentionPickerRequest;

    const editor = localRef.current;
    if (!editor || disabled) return;
    const caret = editorCaret(editor);
    const before = value.slice(0, caret);
    const separator = before && !/\s$/.test(before) ? " @" : "@";
    const nextValue = `${before}${separator}${value.slice(caret)}`;
    const nextCaret = caret + separator.length;

    onChange(nextValue);
    updateTrigger(nextValue, nextCaret);
    window.requestAnimationFrame(() => {
      if (localRef.current) setEditorCaret(localRef.current, nextCaret);
    });
  }, [disabled, mentionPickerRequest, onChange, updateTrigger, value]);

  function choose(result: GlobalSearchResult) {
    if (!trigger) return;
    knownMentions.current.set(`${result.kind}:${result.id}`, result);
    const { value: nextValue, caret: nextCaret } = insertMention(value, trigger, result);
    const nextMentions = mentions.some((mention) => mention.id === result.id && mention.kind === result.kind) ? mentions : [...mentions, result];
    if (localRef.current) renderEditor(localRef.current, nextValue, nextMentions);
    onChange(nextValue);
    if (!mentions.some((mention) => mention.id === result.id && mention.kind === result.kind)) {
      onMentionsChange([...mentions, result]);
    }
    setTrigger(null);
    window.requestAnimationFrame(() => {
      if (localRef.current) setEditorCaret(localRef.current, nextCaret);
    });
  }

  function handleResultClick(event: React.MouseEvent<HTMLButtonElement>) {
    const result = results[Number(event.currentTarget.value)];
    if (result) choose(result);
  }

  function syncEditor() {
    const editor = localRef.current;
    if (!editor) return;
    const text = editorText(editor);
    if (!text) editor.replaceChildren();
    const keys = new Set(Array.from(editor.querySelectorAll<HTMLElement>("[data-mention-key]")).map((chip) => chip.dataset.mentionKey));
    const nextMentions = Array.from(keys).flatMap((key) => {
      const mention = key ? knownMentions.current.get(key) : undefined;
      return mention ? [mention] : [];
    });
    onChange(text);
    if (nextMentions.length !== mentions.length || nextMentions.some((mention, index) => mention !== mentions[index])) onMentionsChange(nextMentions);
    updateTrigger(text, editorCaret(editor));
  }

  return (
    <div className="relative flex min-w-0 flex-1 px-2.5">
      <div
        id={id}
        ref={localRef}
        contentEditable={!disabled}
        suppressContentEditableWarning
        onInput={syncEditor}
        onClick={() => {
          if (localRef.current) updateTrigger(editorText(localRef.current), editorCaret(localRef.current));
        }}
        onPaste={(event) => {
          event.preventDefault();
          if (localRef.current) insertEditorText(localRef.current, event.clipboardData.getData("text/plain"));
          syncEditor();
        }}
        onCopy={(event) => {
          const selection = window.getSelection();
          if (!selection?.rangeCount) return;
          event.preventDefault();
          event.clipboardData.setData("text/plain", editorText(selection.getRangeAt(0).cloneContents()));
        }}
        onCut={(event) => {
          const selection = window.getSelection();
          if (!selection?.rangeCount || disabled) return;
          event.preventDefault();
          const range = selection.getRangeAt(0);
          event.clipboardData.setData("text/plain", editorText(range.cloneContents()));
          range.deleteContents();
          syncEditor();
        }}
        onBeforeInput={(event) => {
          const inputType = (event.nativeEvent as InputEvent).inputType;
          if (inputType === "insertParagraph" || inputType === "insertLineBreak") {
            event.preventDefault();
            if (localRef.current) insertEditorText(localRef.current, "\n");
            syncEditor();
          }
        }}
        onFocus={() => {
          void loadMentionResults("", dossierId, true)
            .then(() => loadMentionResults("", dossierId))
            .catch(() => undefined);
        }}
        onKeyUp={(event) => {
          if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key)) {
            updateTrigger(editorText(event.currentTarget), editorCaret(event.currentTarget));
          }
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (trigger) {
            if (event.key === "ArrowDown" && results.length) {
              event.preventDefault();
              setActiveIndex((current) => (current + 1) % results.length);
              return;
            }
            if (event.key === "ArrowUp" && results.length) {
              event.preventDefault();
              setActiveIndex((current) => (current - 1 + results.length) % results.length);
              return;
            }
            if ((event.key === "Enter" || event.key === "Tab") && results[activeIndex]) {
              event.preventDefault();
              choose(results[activeIndex]);
              return;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              setTrigger(null);
              return;
            }
          }
          onKeyDown?.(event);
          if (event.key === "Enter" && !event.defaultPrevented) {
            event.preventDefault();
            if (localRef.current) insertEditorText(localRef.current, "\n");
            syncEditor();
          }
        }}
        data-placeholder={placeholder}
        aria-label="Message à Assistant Mohasib"
        aria-disabled={disabled}
        className={`${className ?? ""} chat-mention-editor block w-full whitespace-pre-wrap break-words`}
        style={{ minHeight: rows * 20 + 20, maxHeight: 180, overflowY: "auto" }}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={Boolean(trigger)}
        aria-controls={`${id}-mentions`}
      />

      {trigger && (
        <div id={`${id}-mentions`} role="listbox" className={`chat-mention-picker absolute left-0 z-50 max-h-[min(320px,45vh)] w-[min(440px,calc(100vw-32px))] overflow-y-auto border border-[#D8D8D3] bg-white p-1 shadow-[0_14px_36px_rgba(13,21,38,0.14)] ${dropDirection === "down" ? "top-[calc(100%+8px)]" : "bottom-[calc(100%+8px)]"}`}>
          {loading ? (
            <div className="flex items-center gap-2 px-2.5 py-3 text-[10px] font-normal text-[#777E8B]"><Loader2 size={12} className="animate-spin" />Recherche…</div>
          ) : failed ? (
            <p className="px-2.5 py-3 text-[10px] text-[#B42318]">La recherche est indisponible. Réessayez.</p>
          ) : results.length === 0 ? (
            <p className="px-2.5 py-3 text-[10px] text-[#777E8B]">Aucun élément trouvé.</p>
          ) : groupedResults.map(([kind, items]) => {
            const { label, icon: Icon } = KIND_META[kind];
            return (
              <section key={kind} aria-label={label}>
                <div className="flex items-center gap-1.5 px-2.5 pb-0.5 pt-1.5 text-[8.5px] font-medium uppercase tracking-[0.5px] text-[#8A9098]"><Icon size={9} />{label}</div>
                {items.map((result) => {
                  const resultIndex = results.indexOf(result);
                  return (
                    <button
                      key={`${result.kind}-${result.id}`}
                      type="button"
                      value={resultIndex}
                      role="option"
                      aria-selected={resultIndex === activeIndex}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActiveIndex(resultIndex)}
                      onClick={handleResultClick}
                      className={`chat-mention-option flex w-full items-start px-2.5 py-1.5 text-left transition-colors ${resultIndex === activeIndex ? "bg-[#EEEEEB]" : "hover:bg-[#F4F4F1]"}`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5 leading-4">
                        <span className="max-w-[85%] shrink-0 truncate text-[10.5px] font-medium text-[#30343A]" title={result.label}>{result.label}</span>
                        <small className="min-w-0 truncate text-[9px] font-normal text-[#858A92]">{result.description}</small>
                      </span>
                    </button>
                  );
                })}
              </section>
            );
          })}
          <p className="mt-0.5 border-t border-black/[0.06] bg-[#FAFAF8] px-2.5 py-1.5 text-[8.5px] font-normal text-[#92979F]">↑↓ naviguer · Entrée sélectionner · Échap fermer</p>
        </div>
      )}
    </div>
  );
}
