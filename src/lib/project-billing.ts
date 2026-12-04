import { financialCents } from "./financial-summary";
import { isInvoiceBookableStatus } from "./invoice-accounting-lifecycle";
import { isProjectCheckpoint, type ProjectBillingMode, type ProjectEntry, type ProjectInvoice } from "./projects";

export type ProjectAllocation = { invoice_id: string; entry_id: string; amount: number };

export function projectBilling(mode: ProjectBillingMode, entries: ProjectEntry[], invoices: ProjectInvoice[], allocations: ProjectAllocation[]) {
  const invoicesById = new Map(invoices.map(invoice => [invoice.id, invoice]));
  const manualInvoices = invoices.some(invoice => invoice.invoice_type !== "avoir_client"
    && !invoice.project_billing_project_id && (invoice.status === "draft" || isInvoiceBookableStatus(invoice.status)));
  const creditsByInvoice = new Map<string, Array<{ id: string; number: string }>>();
  for (const invoice of invoices) {
    if (invoice.invoice_type !== "avoir_client" || !invoice.linked_invoice_id || !isInvoiceBookableStatus(invoice.status)) continue;
    const credits = creditsByInvoice.get(invoice.linked_invoice_id) ?? [];
    credits.push({ id: invoice.id, number: invoice.invoice_number });
    creditsByInvoice.set(invoice.linked_invoice_id, credits);
  }
  const entryAllocations = new Map<string, Array<{
    invoiceId: string;
    number: string;
    amount: number;
    draft: boolean;
    credits: Array<{ id: string; number: string }>;
  }>>();

  for (const allocation of allocations) {
    const invoice = invoicesById.get(allocation.invoice_id);
    if (!invoice || (invoice.status !== "draft" && !isInvoiceBookableStatus(invoice.status))) continue;
    const list = entryAllocations.get(allocation.entry_id) ?? [];
    list.push({ invoiceId: invoice.id, number: invoice.invoice_number, amount: allocation.amount,
      draft: invoice.status === "draft", credits: creditsByInvoice.get(invoice.id) ?? [] });
    entryAllocations.set(allocation.entry_id, list);
  }

  const rows = entries.filter(entry => entry.billable_value > 0 || entryAllocations.has(entry.id)).map(entry => {
    const linked = entryAllocations.get(entry.id) ?? [];
    const reserved = linked.reduce((sum, line) => sum + (line.draft ? financialCents(line.amount) : 0), 0);
    const issued = linked.reduce((sum, line) => sum + (line.draft ? 0 : financialCents(line.amount)), 0);
    const matchesMode = (mode === "fixed_fee") === (entry.kind === "milestone");
    const complete = !isProjectCheckpoint(entry.kind) || entry.completed;
    const eligible = matchesMode && complete && entry.approved_for_billing;
    const balance = Math.max(0, financialCents(entry.billable_value) - reserved - issued);
    const available = eligible ? balance : 0;
    return { ...entry, linked, reserved: reserved / 100, issued: issued / 100, available: available / 100, complete, matchesMode };
  });

  const available = rows.reduce((sum, row) => sum + financialCents(row.available), 0) / 100;
  return { rows, available: manualInvoices ? 0 : available, manualInvoices };
}
