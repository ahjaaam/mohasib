import { calculateAgentInvoiceAmounts, isIsoDate } from "./chat-agent";
import { computeInvoiceDiscount, DISCOUNT_TYPES, type DiscountType, type DiscountMode } from "./invoice-discounts";
import { normalizeInvoiceVatTreatment, type InvoiceVatTreatment } from "./invoice-vat-treatment";
export type InvoiceOptions = { discount_type?: DiscountType | null; discount_mode?: DiscountMode | null; discount_value?: number; discount_amount?: number; vat_treatment?: InvoiceVatTreatment | null };

export type InvoiceLine = { description: string; quantity: number; unit_price: number; amount: number; tva_rate: number };
export type InvoicePreview = InvoiceOptions & {
  kind: "invoice_draft"; client_id: string; client_name: string; client_email: string | null;
  issue_date: string; due_date: string; tax_rate: number; issue_on_create?: boolean;
  items: InvoiceLine[]; subtotal: number; tax_amount: number; total: number;
};
export type EmailSenderId = "gmail" | "outlook" | "mohasib";
export type EmailSenderChoice = {
  id: EmailSenderId; email: string; available: boolean; reason?: string;
  connect_url?: string; reply_to?: string;
};
export type EmailPreview = {
  kind: "payment_reminder" | "invoice_email"; client_id: string; client_name: string;
  recipient: string; subject: string; message: string;
  senders_unavailable?: boolean; senders?: EmailSenderChoice[]; sender?: EmailSenderChoice;
  tone: "friendly" | "firm";
  invoices: { id: string; number: string; remaining: number; received: number; credited: number; due_date: string | null }[];
  total: number; as_of: string; fingerprint: string;
};
export const PAYMENT_METHODS = ["Virement", "Chèque", "Espèces", "Carte bancaire", "Autre"] as const;
export type PaymentPreview = {
  kind: "record_payment"; invoice_id: string; invoice_number: string; client_id: string; client_name: string;
  amount: number; payment_date: string; payment_method: string | null; reference: string | null; notes: string | null;
  received_before: number; credited: number; remaining_before: number; remaining_after: number; invoice_total: number;
};
export type CorrectionPreview = {
  kind: "invoice_correction"; mode: "draft_update" | "credit_note";
  invoice_id: string; invoice_number: string; client_id: string; client_name: string;
  source_updated_at: string; source_status: string; reason: string; issue_date: string; due_date: string | null; vat_treatment: string | null;
  original_total: number; corrected_total: number; corrected_items: InvoiceLine[]; items: InvoiceLine[]; subtotal: number; tax_rate: number; tax_amount: number; total: number;
  received: number; credited_before: number; remaining_before: number; remaining_after: number; excess_payment: number;
};
export type WorkflowPayload = InvoicePreview | EmailPreview | PaymentPreview | CorrectionPreview;
export function isEmailPreview(payload: WorkflowPayload): payload is EmailPreview { return payload.kind === "payment_reminder" || payload.kind === "invoice_email"; }
export type WorkflowAction = {
  id: string; conversation_id: string; dossier_id: string | null;
  kind: WorkflowPayload["kind"]; status: "pending" | "processing" | "completed" | "cancelled";
  payload: WorkflowPayload; result: { correction_mode?: "draft_update" | "credit_note"; original_invoice_id?: string; excess_payment?: number; corrected_total?: number; payment_id?: string; amount?: number; received_after?: number; credited?: number; remaining_after?: number; invoice_status?: string; invoice_id?: string; number?: string; issued?: boolean; pdf_url?: string; href?: string; email_id?: string; recipient?: string; sender?: string; sender_provider?: EmailSenderId; reference_type?: "provider" | "mohasib"; completed_at?: string } | null;
  created_at: string; updated_at: string; expires_at: string | null; notice?: string;
};

export function isWorkflowExpired(action: Pick<WorkflowAction, "kind" | "expires_at">, now = Date.now()) {
  return action.kind === "invoice_draft" && action.expires_at !== null && Date.parse(action.expires_at) <= now;
}

export function invoicePreviewAmounts(input: Record<string, unknown>, taxRate: number) {
  if (![0, 7, 10, 14, 20].includes(taxRate)) throw new Error("Taux de TVA invalide.");
  const source = Array.isArray(input.items) && input.items.length ? input.items : [{
    description: input.description || "Prestation de services", quantity: input.quantity ?? 1,
    unit_price: calculateAgentInvoiceAmounts(Number(input.amount), taxRate, input.amount_basis === "TTC" ? "TTC" : "HT").subtotal / Number(input.quantity ?? 1),
  }];
  if (source.length > 30) throw new Error("Une facture peut contenir au maximum 30 lignes dans le chat.");
  const items: InvoiceLine[] = source.map((raw: Record<string, unknown>) => {
    const quantity = Number(raw.quantity), unitPrice = Number(raw.unit_price);
    const description = String(raw.description ?? "").trim().slice(0, 500);
    if (!description || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000 || !Number.isFinite(unitPrice) || unitPrice < 0) throw new Error("Description, quantité ou prix invalide.");
    const rate = raw.tva_rate === undefined ? taxRate : Number(raw.tva_rate);
    if (![0, 7, 10, 14, 20].includes(rate)) throw new Error("Taux de TVA de ligne invalide.");
    return { description, quantity, unit_price: unitPrice, amount: Math.round(quantity * unitPrice * 100) / 100, tva_rate: rate };
  });
  const subtotalCents = items.reduce((sum, line) => sum + Math.round(line.amount * 100), 0);
  if (!Number.isSafeInteger(subtotalCents) || subtotalCents <= 0 || subtotalCents > 99_999_999_900) throw new Error("Montant de facture hors limites.");
  const grossTax = items.reduce((sum, line) => sum + line.amount * line.tva_rate / 100, 0);
  const type = input.discount_type ?? (input.discount_value !== undefined && Number(input.discount_value) !== 0 ? "remise_commerciale" : "none");
  const mode = input.discount_mode ?? "percent";
  const value = Number(input.discount_value ?? 0);
  if (!DISCOUNT_TYPES.includes(type as DiscountType) || !["percent", "amount"].includes(String(mode)) || !Number.isFinite(value) || value < 0 || (type === "none" && value !== 0) || (mode === "percent" && value > 100) || (mode === "amount" && value > subtotalCents / 100)) throw new Error("Réduction invalide : précisez son type, son mode et une valeur dans les limites du montant HT.");
  const totals = computeInvoiceDiscount({ grossSubtotal: subtotalCents / 100, grossTax, type: type as DiscountType, mode: mode as DiscountMode, value });
  const vatTreatment = normalizeInvoiceVatTreatment(input.vat_treatment);
  if (input.vat_treatment != null && !vatTreatment) throw new Error("Traitement de TVA invalide.");
  return { items, subtotal: subtotalCents / 100, tax_rate: items.every(i => i.tva_rate === items[0].tva_rate) ? items[0].tva_rate : Math.round(grossTax / (subtotalCents / 100) * 10000) / 100,
    tax_amount: totals.taxAmount, total: totals.total,
    ...(type !== "none" ? { discount_type: type as DiscountType, discount_mode: mode as DiscountMode, discount_value: value, discount_amount: totals.discountAmount } : {}),
    ...(vatTreatment ? { vat_treatment: vatTreatment } : {}),
  };
}

export function validateWorkflowDates(issue: string, due: string) {
  if (!isIsoDate(issue) || !isIsoDate(due) || due < issue) throw new Error("L’échéance doit être une date valide, après ou le jour de l’émission.");
}
export function workflowMoney(value: number) {
  return `${value.toLocaleString("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`;
}
export function emailFingerprint(invoices: EmailPreview["invoices"]) {
  return JSON.stringify([...invoices].sort((a, b) => a.id.localeCompare(b.id)));
}
export function reminderText(client: string, invoices: EmailPreview["invoices"], company: string, tone: EmailPreview["tone"]) {
  const total = invoices.reduce((sum, invoice) => sum + Math.round(invoice.remaining * 100), 0) / 100;
  return `Bonjour ${client},\n\n${tone === "firm" ? "Sauf erreur de notre part, les factures suivantes présentent toujours un solde à régler." : "J’espère que vous allez bien. Je me permets de vous rappeler le solde restant sur les factures suivantes."}\n\n${invoices.map((invoice) => `${invoice.number} : ${workflowMoney(invoice.remaining)}${invoice.due_date ? ` — échéance : ${invoice.due_date}` : ""}`).join("\n")}\n\nTotal restant : ${workflowMoney(total)}.\nPourriez-vous nous indiquer la date de règlement prévue ?\n\nSi votre règlement vient d’être effectué, merci de nous le signaler.\n\nMerci,\n${company}`;
}
