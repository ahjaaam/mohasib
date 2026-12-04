import { describe, expect, it } from "vitest";
import { chatRecordReferences, formatChatRecordReferences } from "./chat-record-references";

describe("chat record references", () => {
  it("uses only supported tool results and internal record paths", () => {
    const result = { invoices: [
      { numero: "F-01", lien: "/comptable-pro/dossiers/dossier-1/factures/invoice-1" },
      { numero: "F-02", lien: "//example.com/factures/invoice-2" },
      { numero: "F-03", lien: "/factures/invoice-3) [lien](https://example.com" },
    ] };
    expect(chatRecordReferences("list_invoices", result)).toEqual([]);
    expect(chatRecordReferences("get_customer_receivables", result)).toEqual([
      { label: "Facture F-01", href: "/comptable-pro/dossiers/dossier-1/factures/invoice-1" },
    ]);
  });

  it("escapes record labels, deduplicates links, and identifies a shortened list", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({
      libelle: "Frais [bancaires]\nconfirmés", lien: `/transactions?transaction_id=tx-${i}`,
    }));
    const references = chatRecordReferences("get_financial_records", { enregistrements: [rows[0], ...rows] });
    const section = formatChatRecordReferences(references);
    expect(section).toContain("[Frais \\[bancaires\\] confirmés](/transactions?transaction_id=tx-0)");
    expect(section.match(/^- /gm)).toHaveLength(8);
    expect(section).not.toContain("tx-8");
    expect(section).toContain("Seuls les huit premiers liens sont affichés.");
    expect(formatChatRecordReferences([])).toBe("");
  });
});
