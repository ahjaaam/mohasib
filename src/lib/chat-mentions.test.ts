import { describe, expect, it } from "vitest";
import { findMentionTrigger, inlineMentionSegments, insertMention, parseMentionReferences } from "./chat-mentions";

describe("chat mentions", () => {
  it("finds an @ query at the caret, including spaces", () => {
    expect(findMentionTrigger("Créer une facture pour @Atlas sa", 35)).toEqual({
      start: 23,
      end: 35,
      query: "Atlas sa",
    });
  });

  it("does not treat an email address as a mention", () => {
    expect(findMentionTrigger("Écrire à contact@example.com", 28)).toBeNull();
  });

  it("inserts the selected label without losing the rest of the prompt", () => {
    const trigger = findMentionTrigger("Facture pour @Atl demain", 17);
    expect(trigger).not.toBeNull();
    expect(insertMention("Facture pour @Atl demain", trigger!, {
      id: "client-1",
      kind: "client",
      label: "Atlas SARL",
      description: "Client",
    })).toEqual({ value: "Facture pour Atlas SARL demain", caret: 24 });
  });

  it("accepts only supported, unique references", () => {
    expect(parseMentionReferences([
      { id: "1", kind: "client" },
      { id: "1", kind: "client" },
      { id: "2", kind: "unknown" },
      null,
    ])).toEqual([{ id: "1", kind: "client" }]);
  });

  const adidas = { id: "adidas", kind: "client" as const, label: "ADIDAS LLC", description: "Client" };

  it("keeps a selected client between the surrounding invoice instructions", () => {
    const value = "create an invoice for @adi with 900dh ttc amount";
    const trigger = findMentionTrigger(value, value.indexOf(" with"))!;
    const inserted = insertMention(value, trigger, adidas);
    expect(inserted.value).toBe("create an invoice for ADIDAS LLC with 900dh ttc amount");
    expect(inlineMentionSegments(inserted.value, [adidas])).toEqual([
      { text: "create an invoice for " },
      { text: "ADIDAS LLC", mention: adidas },
      { text: " with 900dh ttc amount" },
    ]);
    expect(inserted.caret).toBe(inserted.value.indexOf("with"));
  });

  it("drops the reference when its label is edited or deleted", () => {
    expect(inlineMentionSegments("for ADIDAS with 900dh", [adidas]).every((part) => !part.mention)).toBe(true);
    expect(inlineMentionSegments("for  with 900dh", [adidas]).every((part) => !part.mention)).toBe(true);
  });

  it("matches complete labels, repeated tags, punctuation and multiline messages", () => {
    const short = { ...adidas, id: "short", label: "ADIDAS" };
    const value = "ADIDAS LLC,\npay ADIDAS LLC!";
    const segments = inlineMentionSegments(value, [short, adidas]);
    expect(segments.map((part) => part.text).join("")).toBe(value);
    expect(segments.filter((part) => part.mention).map((part) => part.mention?.id)).toEqual(["adidas", "adidas"]);
    expect(inlineMentionSegments("ADIDAS LLCextra", [adidas]).some((part) => part.mention)).toBe(false);
  });
});
