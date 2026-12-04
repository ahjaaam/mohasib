import { isInvoiceBookableStatus } from "./invoice-accounting-lifecycle";
import { isIsoDate } from "./chat-agent";
import { businessDate } from "./finance/period";
import { outstandingCentimes, toCentimes } from "./finance/money";

export type ReceivableCustomer = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  whatsapp?: string | null;
};

export type ReceivableDocument = {
  id: string;
  client_id: string | null;
  invoice_number: string;
  invoice_type: string | null;
  linked_invoice_id: string | null;
  issue_date: string;
  due_date: string | null;
  total: number | string;
  currency: string | null;
  status: string;
  relance_count?: number | null;
  last_relance_at?: string | null;
  clients?: ReceivableCustomer | null;
};

export type ReceivablePayment = {
  id: string;
  invoice_id: string | null;
  montant: number | string;
  date_paiement: string;
  allocation_status: string;
  payment_type: string;
};

export type CustomerReceivable = Omit<ReceivableDocument, "total" | "relance_count"> & {
  total: number;
  relance_count: number;
  received: number;
  credited: number;
  remaining: number;
  overdue: boolean;
  settlement: "unpaid" | "partial" | "settled";
  payment_count: number;
  last_payment_date: string | null;
  credit_note_ids: string[];
};

export type CustomerReceivables = {
  status: "ok" | "empty";
  currency: "MAD";
  as_of: string;
  calculated_at: string;
  basis: "confirmed_payments_and_linked_credit_notes";
  definition: string;
  outstanding: number;
  overdue: number;
  outstanding_count: number;
  overdue_count: number;
  invoice_count: number;
  unapplied_credit: number;
  warnings: string[];
  invoices: CustomerReceivable[];
};

export type ReceivablesFailure = {
  status: "forbidden" | "unavailable";
  message: string;
};
export type CustomerReceivablesResult = CustomerReceivables | ReceivablesFailure;

export function receivablesToday(now = new Date()) {
  return businessDate(now);
}

// Work in centimes throughout. Denormalized invoice settlement fields and bank
// transactions are deliberately not added: confirmed allocations already cover
// both manually recorded receipts and bank-linked payments.
function cents(value: number | string) {
  if (value == null || (typeof value === "string" && !value.trim()) || !Number.isFinite(Number(value)) || Number(value) < 0) {
    throw new Error("Montant invalide dans les justificatifs de créance.");
  }
  const result = Number(toCentimes(value));
  if (!Number.isSafeInteger(result)) throw new Error("Montant hors limites.");
  return result;
}

export function calculateCustomerReceivables(
  documents: ReceivableDocument[],
  payments: ReceivablePayment[],
  now = new Date(),
): CustomerReceivables {
  const today = receivablesToday(now);
  const eligible = documents.filter((document) => {
    if (!isInvoiceBookableStatus(document.status)) return false;
    if (!["facture", "avoir_client"].includes(document.invoice_type ?? "facture")) return false;
    if (!isIsoDate(document.issue_date)) throw new Error("Date de facture invalide.");
    return document.issue_date <= today;
  });
  if (eligible.some((document) => (document.currency ?? "MAD").toUpperCase() !== "MAD")) {
    throw new Error("Les créances en devises doivent être consultées séparément des créances en MAD.");
  }

  const invoices = eligible.filter((document) => (document.invoice_type ?? "facture") === "facture");
  const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const credits = new Map<string, { amount: number; ids: string[] }>();
  let unappliedCredit = 0;
  const warnings = new Set<string>();
  for (const credit of eligible.filter((document) => document.invoice_type === "avoir_client")) {
    const amount = cents(credit.total);
    const target = credit.linked_invoice_id ? invoiceById.get(credit.linked_invoice_id) : null;
    if (!target || target.client_id !== credit.client_id) {
      unappliedCredit += amount;
      warnings.add("Des avoirs sans facture liée admissible sont présentés séparément et ne réduisent pas les soldes des autres factures.");
      continue;
    }
    const entry = credits.get(target.id) ?? { amount: 0, ids: [] };
    if (entry.ids.includes(credit.id)) continue;
    entry.amount += amount;
    entry.ids.push(credit.id);
    credits.set(target.id, entry);
  }

  const received = new Map<string, { amount: number; count: number; lastDate: string | null }>();
  const paymentIds = new Set<string>();
  for (const payment of payments) {
    if (payment.allocation_status !== "confirmed" || payment.payment_type !== "encaissement") continue;
    if (!payment.invoice_id || !invoiceById.has(payment.invoice_id) || paymentIds.has(payment.id)) continue;
    if (!isIsoDate(payment.date_paiement)) throw new Error("Date de paiement invalide.");
    if (payment.date_paiement > today) continue;
    paymentIds.add(payment.id);
    const entry = received.get(payment.invoice_id) ?? { amount: 0, count: 0, lastDate: null };
    entry.amount += cents(payment.montant);
    entry.count++;
    if (!entry.lastDate || payment.date_paiement > entry.lastDate) entry.lastDate = payment.date_paiement;
    received.set(payment.invoice_id, entry);
  }

  let outstanding = 0;
  let overdue = 0;
  let outstandingCount = 0;
  let overdueCount = 0;
  const rows = invoices.map((invoice): CustomerReceivable => {
    const total = cents(invoice.total);
    const paid = received.get(invoice.id) ?? { amount: 0, count: 0, lastDate: null };
    const credit = credits.get(invoice.id) ?? { amount: 0, ids: [] };
    const remaining = Number(outstandingCentimes(BigInt(total), BigInt(paid.amount), BigInt(credit.amount)));
    if (paid.amount + credit.amount > total) {
      warnings.add("Certains règlements et avoirs dépassent le montant de leur facture ; l’excédent n’est pas imputé aux autres factures.");
    }
    if (invoice.due_date && !isIsoDate(invoice.due_date)) throw new Error("Date d’échéance invalide.");
    const isOverdue = remaining > 0 && Boolean(invoice.due_date && invoice.due_date < today);
    outstanding += remaining;
    if (remaining > 0) outstandingCount++;
    if (isOverdue) { overdue += remaining; overdueCount++; }
    return {
      ...invoice,
      total: total / 100,
      relance_count: invoice.relance_count ?? 0,
      received: paid.amount / 100,
      credited: credit.amount / 100,
      remaining: remaining / 100,
      overdue: isOverdue,
      settlement: remaining === 0 ? "settled" : paid.amount + credit.amount > 0 ? "partial" : "unpaid",
      payment_count: paid.count,
      last_payment_date: paid.lastDate,
      credit_note_ids: credit.ids,
    };
  }).sort((a, b) => Number(b.overdue) - Number(a.overdue)
    || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.id.localeCompare(b.id));

  return {
    status: rows.length ? "ok" : "empty",
    currency: "MAD",
    as_of: today,
    calculated_at: now.toISOString(),
    basis: "confirmed_payments_and_linked_credit_notes",
    definition: "Solde actuel des factures clients finalisées, après encaissements confirmés et avoirs finalisés liés, toutes dates d’émission jusqu’à aujourd’hui. Ce calcul ne reconstitue pas un solde historique.",
    outstanding: outstanding / 100,
    overdue: overdue / 100,
    outstanding_count: outstandingCount,
    overdue_count: overdueCount,
    invoice_count: rows.length,
    unapplied_credit: unappliedCredit / 100,
    warnings: [...warnings],
    invoices: rows,
  };
}
