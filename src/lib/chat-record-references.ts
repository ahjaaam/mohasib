type RecordReference = { label: string; href: string };

const recordPath = /^(?:\/comptable-pro\/dossiers\/[\w-]+)?\/(?:factures\/[\w-]+|transactions\?transaction_id=[\w-]+)$/;
const referenceLimit = 8;

export function chatRecordReferences(tool: string, result: unknown) {
  if (typeof result !== "object" || result === null) return [];
  const output = result as Record<string, unknown>;
  const rows = tool === "get_customer_receivables" ? output.invoices
    : tool === "get_financial_records" ? output.enregistrements : undefined;
  if (!Array.isArray(rows)) return [];

  const references: RecordReference[] = [];
  for (const row of rows) {
    if (typeof row !== "object" || row === null || typeof row.lien !== "string" || !recordPath.test(row.lien)) continue;
    const label = typeof row.numero === "string" ? `Facture ${row.numero}` : row.libelle;
    if (typeof label !== "string" || !label.trim()) continue;
    references.push({ label: label.trim(), href: row.lien });
  }
  return references;
}

export function formatChatRecordReferences(references: RecordReference[]) {
  const unique = [...new Map(references.map(reference => [reference.href, reference])).values()];
  if (!unique.length) return "";

  const links = unique.slice(0, referenceLimit).map(({ label, href }) => {
    const escapedLabel = label.replace(/\s+/g, " ").slice(0, 120).replace(/[\\`*_[\]<>!&]/g, "\\$&");
    return `- [${escapedLabel}](${href})`;
  });
  const abbreviated = unique.length > referenceLimit ? "\n\nSeuls les huit premiers liens sont affichés." : "";
  return `\n\n### Justificatifs consultés\n\n${links.join("\n")}${abbreviated}`;
}
