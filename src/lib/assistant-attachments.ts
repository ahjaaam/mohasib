import { PDFParse } from "pdf-parse";
import JSZip from "jszip";
import * as XLSX from "xlsx";

export const ASSISTANT_ATTACHMENT_MAX_FILES = 3;
export const ASSISTANT_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ASSISTANT_ATTACHMENT_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const ASSISTANT_ATTACHMENT_MAX_TEXT = 24_000;
export const ASSISTANT_ATTACHMENT_ACCEPT = ".pdf,.docx,.xlsx,.xls,.csv,.txt,application/pdf,text/plain,text/csv";

export type ExtractedAssistantAttachment = {
  name: string;
  text: string;
  truncated: boolean;
};

export async function extractAssistantAttachment(file: File, maxTextLength: number): Promise<ExtractedAssistantAttachment> {
  if (file.size < 1 || file.size > ASSISTANT_ATTACHMENT_MAX_BYTES) {
    throw new Error("Chaque fichier doit faire moins de 10 Mo.");
  }

  const extension = file.name.split(".").pop()?.toLowerCase();
  const bytes = Buffer.from(await file.arrayBuffer());
  let text = "";

  if (extension === "pdf") {
    if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("Le fichier PDF semble invalide.");
    const parser = new PDFParse({ data: bytes });
    try {
      const parsed = await parser.getText();
      text = parsed.pages.map((page) => page.text).join("\n");
    } finally {
      await parser.destroy();
    }
  } else if (extension === "txt" || extension === "csv") {
    text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } else if (extension === "docx") {
    const zip = await JSZip.loadAsync(bytes);
    const document = zip.file("word/document.xml");
    if (!document) throw new Error("Le document Word ne contient pas de texte lisible.");
    const xml = await document.async("string");
    text = xml
      .replace(/<w:tab\b[^>]*\/?\s*>/g, "\t")
      .replace(/<w:br\b[^>]*\/?\s*>|<\/w:p>/g, "\n")
      .replace(/<[^>]*>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");
  } else if (extension === "xlsx" || extension === "xls") {
    const workbook = XLSX.read(bytes, { type: "buffer", cellDates: false });
    text = workbook.SheetNames.map((name) => {
      const sheet = workbook.Sheets[name];
      return `Feuille : ${name}\n${XLSX.utils.sheet_to_csv(sheet, { blankrows: false })}`;
    }).join("\n\n");
  } else {
    throw new Error("Formats acceptés : PDF, Word (.docx), Excel (.xlsx/.xls), CSV ou TXT.");
  }

  const normalized = text
    .replace(/\u0000/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (normalized.length < 20) throw new Error("Aucun texte exploitable trouvé dans le fichier.");

  return {
    name: file.name.slice(0, 180),
    text: normalized.slice(0, maxTextLength),
    truncated: normalized.length > maxTextLength,
  };
}
