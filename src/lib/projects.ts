import { financialCents } from "./financial-summary";
import { isInvoiceBookableStatus } from "./invoice-accounting-lifecycle";

export const PROJECT_STATUSES = {
  draft: "Brouillon",
  in_progress: "En cours",
  closed: "Clôturé",
} as const;

export const PROJECT_LINK_LABELS = {
  client: "Client",
  supplier: "Fournisseur",
  invoice: "Facture",
  quote: "Devis",
  purchase_order: "Bon de commande",
} as const;

export type ProjectStatus = keyof typeof PROJECT_STATUSES;
export type ProjectLinkKind = keyof typeof PROJECT_LINK_LABELS;
export type ProjectEntryKind = "task" | "time" | "expense" | "milestone";

export const PROJECT_BILLING_MODES = {
  time_and_materials: "Au temps et aux dépenses",
  fixed_fee: "Au forfait par jalon",
} as const;
export type ProjectBillingMode = keyof typeof PROJECT_BILLING_MODES;

export const PROJECT_ENTRY_LABELS = { task: "Tâche", time: "Temps", expense: "Dépense", milestone: "Jalon" };

export function isProjectCheckpoint(kind: ProjectEntryKind) {
  return kind === "task" || kind === "milestone";
}

export type Project = {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  assignee_id: string | null;
  deadline: string | null;
  estimate: number | null;
  billing_mode: ProjectBillingMode;
  remaining_cost_estimate: number | null;
};

export type ProjectEntry = {
  id: string;
  kind: ProjectEntryKind;
  title: string;
  entry_date: string | null;
  hours: number | null;
  cost: number;
  billable_value: number;
  completed: boolean;
  approved_for_billing: boolean;
  assignee_id: string | null;
  estimated_hours: number | null;
  is_blocked: boolean;
};

export type ProjectOption = { value: string; label: string };
export type ProjectLink = {
  id: string;
  kind: ProjectLinkKind;
  label: string;
  href?: string;
  detail?: string;
  generated?: boolean;
};

export type ProjectInvoice = {
  id: string;
  invoice_number: string;
  invoice_type: "facture" | "devis" | "avoir_client" | null;
  status: string;
  devis_status: string | null;
  currency: string;
  client_id: string | null;
  linked_invoice_id: string | null;
  subtotal: number;
  discount_amount: number | null;
  project_billing_project_id: string | null;
};

export function projectFinances(entries: ProjectEntry[], invoices: ProjectInvoice[], mode: ProjectBillingMode = "time_and_materials") {
  const values = { task: 0, time: 0, expense: 0, milestone: 0 };
  let billable = 0;
  let cost = 0;
  let hundredthsOfHours = 0;
  for (const entry of entries) {
    const value = financialCents(entry.billable_value);
    values[entry.kind] += value;
    if ((mode === "fixed_fee") === (entry.kind === "milestone")
      && (!isProjectCheckpoint(entry.kind) || entry.completed)) billable += value;
    cost += financialCents(entry.cost);
    hundredthsOfHours += Math.round((entry.hours ?? 0) * 100);
  }

  let invoiced = 0;
  let draft = 0;
  let foreignCurrency = false;
  for (const invoice of invoices) {
    if (invoice.status !== "draft" && !isInvoiceBookableStatus(invoice.status)) continue;
    if (invoice.currency.toUpperCase() !== "MAD") {
      foreignCurrency = true;
      continue;
    }
    const amount = Math.abs(financialCents(invoice.subtotal) - financialCents(invoice.discount_amount ?? 0));
    if (invoice.status === "draft") {
      if (invoice.invoice_type !== "avoir_client") draft += amount;
    } else {
      invoiced += invoice.invoice_type === "avoir_client" ? -amount : amount;
    }
  }

  return {
    timeValue: values.time / 100,
    taskValue: values.task / 100,
    expenseValue: values.expense / 100,
    milestoneValue: values.milestone / 100,
    billable: billable / 100,
    hours: hundredthsOfHours / 100,
    cost: cost / 100,
    draft: draft / 100,
    invoiced: invoiced / 100,
    toInvoice: Math.max(0, billable - invoiced) / 100,
    profit: (invoiced - cost) / 100,
    margin: invoiced > 0 ? (invoiced - cost) / invoiced : null,
    foreignCurrency,
  };
}


export function projectForecast(revenue: number | null, remainingCost: number | null, actualCost: number) {
  if (revenue === null || remainingCost === null) return null;
  const totalRevenue = financialCents(revenue);
  const cost = financialCents(remainingCost) + financialCents(actualCost);
  return {
    cost: cost / 100,
    profit: (totalRevenue - cost) / 100,
    margin: totalRevenue > 0 ? (totalRevenue - cost) / totalRevenue : null,
  };
}
