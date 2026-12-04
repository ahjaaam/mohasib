import { inlineMentionSegments } from "../../lib/chat-mentions";
import type { ChatMention } from "../../lib/global-search";

export function editorText(root: Node): string {
  if (root instanceof HTMLElement && root.dataset.editorTail !== undefined) return "";
  if (root instanceof HTMLElement && root.dataset.mentionLabel !== undefined) return root.dataset.mentionLabel;
  if (root.nodeType === Node.TEXT_NODE) return root.textContent ?? "";
  if (root.nodeName === "BR") return "\n";
  let text = "";
  for (const child of Array.from(root.childNodes)) {
    const block = child.nodeName === "DIV" || child.nodeName === "P";
    // Native mobile editing may produce block elements instead of text newlines.
    if (block && text && !text.endsWith("\n")) text += "\n";
    const emptyLine = block && child.childNodes.length === 1 && child.firstChild?.nodeName === "BR";
    text += emptyLine ? "" : editorText(child);
    if (block && child.nextSibling && !text.endsWith("\n")) text += "\n";
  }
  return text;
}

export function editorCaret(root: HTMLElement): number {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !root.contains(selection.anchorNode)) return editorText(root).length;
  const range = selection.getRangeAt(0).cloneRange();
  range.selectNodeContents(root);
  range.setEnd(selection.anchorNode!, selection.anchorOffset);
  return editorText(range.cloneContents()).length;
}

export function setEditorCaret(root: HTMLElement, offset: number) {
  root.focus();
  const range = document.createRange();
  let remaining = offset;
  function locate(parent: Node): boolean {
    for (const node of Array.from(parent.childNodes)) {
      const length = editorText(node).length;
      if (node instanceof HTMLElement && node.dataset.mentionLabel !== undefined) {
        if (remaining <= length) {
          if (remaining === 0) range.setStartBefore(node);
          else range.setStartAfter(node);
          return true;
        }
      } else if (node.nodeType === Node.TEXT_NODE && remaining <= length) {
        range.setStart(node, remaining);
        return true;
      } else if (node.childNodes.length && remaining <= length && locate(node)) return true;
      remaining -= length;
    }
    return false;
  }
  if (!locate(root)) {
    range.selectNodeContents(root);
    range.collapse(false);
  }
  range.collapse(true);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export function renderEditor(root: HTMLElement, value: string, mentions: ChatMention[]) {
  const fragment = document.createDocumentFragment();
  for (const segment of inlineMentionSegments(value, mentions)) {
    if (!segment.mention) {
      fragment.append(document.createTextNode(segment.text));
      continue;
    }
    const mention = segment.mention;
    const chip = document.createElement("span");
    chip.contentEditable = "false";
    chip.dataset.mentionLabel = mention.label;
    chip.dataset.mentionKey = `${mention.kind}:${mention.id}`;
    chip.className = "chat-inline-mention";
    chip.title = mention.description;
    const label = document.createElement("span");
    label.textContent = mention.label;
    chip.append(label);
    fragment.append(chip);
  }
  // A trailing text node gives the caret somewhere to land after the last chip.
  fragment.append(document.createTextNode(""));
  root.replaceChildren(fragment);
}

export function insertEditorText(root: HTMLElement, text: string) {
  root.focus();
  const selection = window.getSelection();
  if (!selection?.rangeCount || !root.contains(selection.anchorNode)) setEditorCaret(root, editorText(root).length);
  const range = window.getSelection()!.getRangeAt(0);
  range.deleteContents();
  const node = document.createTextNode(text);
  range.insertNode(node);
  if (text.endsWith("\n")) {
    // Browsers need a trailing line box to keep the caret after a final newline.
    const tail = document.createElement("br");
    tail.dataset.editorTail = "true";
    node.after(tail);
  }
  range.setStartAfter(node);
  range.collapse(true);
  selection?.removeAllRanges();
  selection?.addRange(range);
}
