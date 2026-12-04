import { z } from "zod";
import { isIsoDate } from "./chat-agent";

const date = z.string().refine(isIsoDate, "Indiquez une date réelle au format YYYY-MM-DD.");
const text = z.string().trim().min(1).max(200);
export const businessFilters = z.object({
  query: text.optional(), date_from: date.optional(), date_to: date.optional(),
  offset: z.number().int().min(0).max(100000).default(0), limit: z.number().int().min(1).max(20).default(10),
}).strict().refine(v => !v.date_from || !v.date_to || v.date_from <= v.date_to, "La date de début doit précéder la date de fin.");
const filterFields = businessFilters.shape;
export const transactionFilters = z.object({ ...filterFields,
  type: z.enum(["income", "expense", "all"]).default("all"),
  category: text.optional(), supplier: text.optional(), workflow_status: z.enum(["imported", "matched", "reviewed", "posted"]).optional(),
  amount_min: z.number().finite().min(0).optional(), amount_max: z.number().finite().min(0).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
}).strict().refine(v => !v.date_from || !v.date_to || v.date_from <= v.date_to, "Période invalide.")
  .refine(v => v.amount_min === undefined || v.amount_max === undefined || v.amount_min <= v.amount_max, "Montants invalides.");
export const archiveFilters = z.object({ ...filterFields, kind: z.enum(["document", "purchase", "invoice"]).default("document"), category: text.optional(), expires_before: date.optional() }).strict()
  .refine(v => !v.date_from || !v.date_to || v.date_from <= v.date_to, "Période invalide.");
export const EXPORT_KINDS = ["transactions", "sales_journal", "purchase_journal", "ledger", "balance", "archive_inventory"] as const;
export const exportFilters = z.object({ kind: z.enum(EXPORT_KINDS), format: z.enum(["xlsx", "csv"]).default("xlsx"), date_from: date, date_to: date }).strict()
  .refine(v => v.date_from <= v.date_to, "Période invalide.");
export type BusinessExport = z.infer<typeof exportFilters>;
export const recordId = z.string().uuid();
export const metadataChange = z.object({ id: recordId, expected_updated_at: z.string().datetime({ offset: true }), changes: z.record(z.string(), z.unknown()) }).strict();
export function literalLike(value: string) { return value.replace(/[\\%_]/g, "\\$&"); }
export function csvCell(value: unknown) {
  let s = String(value ?? "");
  if (typeof value === "string" && /^[\s\u0000-\u001f]*[=+\-@]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
export function csvFile(headers: string[], rows: unknown[][]) { return "\uFEFF" + [headers, ...rows].map(row => row.map(csvCell).join(";")).join("\r\n"); }
