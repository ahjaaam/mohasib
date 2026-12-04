// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { editorCaret, editorText, insertEditorText, renderEditor, setEditorCaret } from "./mention-editor";

const client = { id: "client-1", kind: "client" as const, label: "ADIDAS LLC", description: "Client" };

function editor(value: string) {
  const root = document.createElement("div");
  root.contentEditable = "true";
  document.body.replaceChildren(root);
  renderEditor(root, value, [client]);
  return root;
}

describe("inline mention editor", () => {
  it("renders locked label-only chips without a remove button or @", () => {
    const root = editor("Invoice for ADIDAS LLC with 900dh TTC");
    const chip = root.querySelector<HTMLElement>("[data-mention-key]")!;
    expect(chip.contentEditable).toBe("false");
    expect(chip.dataset.mentionKey).toBe("client:client-1");
    expect(chip.querySelector("button")).toBeNull();
    expect(chip.textContent).toBe("ADIDAS LLC");
    expect(editorText(root)).toBe("Invoice for ADIDAS LLC with 900dh TTC");
  });

  it("preserves the caret and inserts text after a complete chip", () => {
    const root = editor("Invoice for ADIDAS LLC with 900dh TTC");
    const offset = "Invoice for ADIDAS LLC".length;
    setEditorCaret(root, offset);
    expect(editorCaret(root)).toBe(offset);
    expect(window.getSelection()?.anchorNode?.parentElement?.closest("[data-mention-key]")).toBeNull();
    insertEditorText(root, " please");
    expect(editorText(root)).toBe("Invoice for ADIDAS LLC please with 900dh TTC");
    expect(root.querySelectorAll("[data-mention-key]")).toHaveLength(1);
  });

  it("keeps newlines in messages without serializing the caret's trailing line box", () => {
    const root = editor("ADIDAS LLC ");
    setEditorCaret(root, editorText(root).length);
    insertEditorText(root, "\n");
    insertEditorText(root, "Second line");
    expect(editorText(root)).toBe("ADIDAS LLC \nSecond line");
  });

  it("treats pasted markup and special characters as text", () => {
    const root = editor("");
    setEditorCaret(root, 0);
    insertEditorText(root, '<img src=x onerror="alert(1)">');
    expect(root.querySelector("img")).toBeNull();
    expect(editorText(root)).toBe('<img src=x onerror="alert(1)">');
  });

  it("reads line breaks created by native mobile content editing", () => {
    const root = editor("");
    root.innerHTML = "First line<div>Second line</div><div><br></div>";
    expect(editorText(root)).toBe("First line\nSecond line\n");
  });
});
