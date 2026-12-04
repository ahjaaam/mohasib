import { describe, expect, it } from "vitest";
import { extractAssistantAttachment } from "./assistant-attachments";

describe("assistant attachment extraction", () => {
  it("extracts and normalizes a text attachment", async () => {
    const file = new File(
      ["Chiffre d’affaires : 25 000 MAD\n\n\nDépenses :   8 000 MAD"],
      "situation.txt",
      { type: "text/plain" },
    );

    await expect(extractAssistantAttachment(file, 24_000)).resolves.toEqual({
      name: "situation.txt",
      text: "Chiffre d’affaires : 25 000 MAD\n\nDépenses : 8 000 MAD",
      truncated: false,
    });
  });

  it("marks extracted text as truncated when it exceeds the message allowance", async () => {
    const file = new File(["Une ligne comptable suffisamment longue pour être analysée."], "note.txt");

    const extracted = await extractAssistantAttachment(file, 24);

    expect(extracted.text).toHaveLength(24);
    expect(extracted.truncated).toBe(true);
  });

  it("rejects unsupported file formats", async () => {
    const file = new File(["Contenu non pris en charge mais suffisamment long."], "photo.png");

    await expect(extractAssistantAttachment(file, 24_000)).rejects.toThrow("Formats acceptés");
  });
});
