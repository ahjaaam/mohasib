import type { ChatMention, GlobalSearchKind } from "./global-search";

const MENTION_KINDS = new Set<GlobalSearchKind>([
  "client",
  "invoice",
  "supplier",
  "transaction",
  "document",
  "dossier",
]);

export type MentionTrigger = { start: number; end: number; query: string };

export function findMentionTrigger(value: string, caret: number): MentionTrigger | null {
  const beforeCaret = value.slice(0, caret);
  const match = beforeCaret.match(/(^|\s)@([^@\n]{0,60})$/);
  if (!match) return null;

  const atOffset = match[0].lastIndexOf("@");
  const start = beforeCaret.length - match[0].length + atOffset;
  return { start, end: caret, query: match[2].trimStart() };
}

export function insertMention(value: string, trigger: MentionTrigger, mention: ChatMention) {
  const before = value.slice(0, trigger.start);
  const after = value.slice(trigger.end).replace(/^\s*/, "");
  const token = mention.label;
  const nextValue = `${before}${token} ${after}`;
  return { value: nextValue, caret: before.length + token.length + 1 };
}

// Keep the text identical in the textarea and its highlight layer so wrapping
// and the caret stay aligned, including when two labels share a prefix.
export function inlineMentionSegments(value: string, mentions: ChatMention[]) {
  const candidates = mentions.filter((mention) => mention.label.length > 0).sort((a, b) => b.label.length - a.label.length);
  const segments: Array<{ text: string; mention?: ChatMention }> = [];
  let start = 0;
  let index = 0;
  while (index < value.length) {
    const mention = (index === 0 || /\s/.test(value[index - 1]))
      ? candidates.find((item) => {
        const token = item.label;
        const end = index + token.length;
        return value.startsWith(token, index) && (end === value.length || /[\s.,!?;:)]/.test(value[end]));
      })
      : undefined;
    if (!mention) {
      index++;
      continue;
    }
    if (index > start) segments.push({ text: value.slice(start, index) });
    const text = mention.label;
    segments.push({ text, mention });
    index += text.length;
    start = index;
  }
  if (start < value.length) segments.push({ text: value.slice(start) });
  return segments;
}

export function parseMentionReferences(value: unknown): Array<Pick<ChatMention, "id" | "kind">> {
  if (!Array.isArray(value)) return [];

  const unique = new Map<string, Pick<ChatMention, "id" | "kind">>();
  for (const item of value.slice(0, 8)) {
    if (!item || typeof item !== "object") continue;
    const id = "id" in item && typeof item.id === "string" ? item.id.trim().slice(0, 120) : "";
    const kind = "kind" in item && typeof item.kind === "string" ? item.kind as GlobalSearchKind : null;
    if (!id || !kind || !MENTION_KINDS.has(kind)) continue;
    unique.set(`${kind}:${id}`, { id, kind });
  }
  return [...unique.values()];
}
