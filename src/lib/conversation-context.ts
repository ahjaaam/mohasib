import type { InvoiceOptions, WorkflowAction } from "./chat-workflows";

export type ConversationContext = {
  pending_invoice?: { mode: "create" | "preview"; input: Record<string, unknown> } | null;
  active_client?: { id: string; name: string } | null;
  active_invoice?: { id: string; number: string; client_id: string; status?: string } | null;
  invoice_template?: InvoiceOptions & { source_action_id?: string; source_invoice_id?: string; client_id: string; client_name: string; items: Array<{ description: string; quantity: number; unit_price: number; tva_rate?: number }>; tax_rate: number; due_date: string } | null;
  active_action?: { id: string; kind: string; status: string } | null;
  financial_period?: { period: string; date_from: string | null; date_to: string; comparison: { date_from: string | null; date_to: string } | null } | null;
  task?: { kind: string; needs_clarification?: boolean; candidates?: Array<{ id: string; number?: string; name?: string }> } | null;
};
export function contextFromAction(action: WorkflowAction): ConversationContext {
  if (action.status === "cancelled") return {};
  const p = action.payload;
  const context: ConversationContext = {
    active_client: { id: p.client_id, name: p.client_name },
    active_action: { id: action.id, kind: action.kind, status: action.status },
    task: { kind: p.kind === "invoice_draft" ? "invoice_creation" : p.kind },
  };
  if (p.kind === "invoice_draft") {
    context.pending_invoice = null;
    context.invoice_template = { source_action_id: action.id, client_id: p.client_id, client_name: p.client_name, items: p.items.map(({ description, quantity, unit_price, tva_rate }) => ({ description, quantity, unit_price, tva_rate })), tax_rate: p.tax_rate, due_date: p.due_date, discount_type: p.discount_type, discount_mode: p.discount_mode, discount_value: p.discount_value, vat_treatment: p.vat_treatment };
    context.active_invoice = action.result?.invoice_id ? { id: action.result.invoice_id, number: action.result.number ?? "", client_id: p.client_id } : null;
  } else if (p.kind === "invoice_correction") {
    context.active_invoice = { id: p.invoice_id, number: p.invoice_number, client_id: p.client_id };
    context.invoice_template = action.status === "completed" && p.mode === "credit_note" && p.corrected_items.length ? { source_action_id: action.id, client_id: p.client_id, client_name: p.client_name, items: p.corrected_items, tax_rate: p.tax_rate, due_date: p.due_date ?? "" } : null;
  } else if (p.kind === "record_payment") {
    context.active_invoice = { id: p.invoice_id, number: p.invoice_number, client_id: p.client_id };
    context.invoice_template = null;
  } else if (p.kind === "invoice_email" && p.invoices.length === 1) {
    context.active_invoice = { id: p.invoices[0].id, number: p.invoices[0].number, client_id: p.client_id };
  } else context.active_invoice = null;
  return context;
}
export function contextFromTool(name: string, result: any): ConversationContext | null {
  if (!result || typeof result !== "object" || ["unavailable", "forbidden"].includes(result.statut)) return null;
  if (result.statut === "client_details_required" && result.pending_invoice) return { pending_invoice: result.pending_invoice, active_client: null, active_invoice: null, task: { kind: "client_details", needs_clarification: true } };
  if (["client_created", "client_updated", "client_ready"].includes(result.statut) && result.client?.id) return { active_client: { id: result.client.id, name: result.client.name }, active_invoice: null, active_action: null, task: { kind: "client_management" } };
  if (result.statut === "existing_client_conflict") return { active_client: null, active_invoice: null, task: { kind: "client_selection", needs_clarification: true } };
  if (name === "find_clients") {
    const clients = result.clients ?? [];
    const only = result.matching_count === 1 && clients.length === 1;
    return { active_client: only ? { id: clients[0].id, name: clients[0].name } : null, active_invoice: null, task: { kind: "client_selection", needs_clarification: !only } };
  }
  if (result.action?.payload?.client_id) return contextFromAction(result.action);
  if (result.action) return null;
  if (name === "list_invoices") {
    if (result.statut === "ambiguous_client") return { invoice_template: null, active_client: null, active_invoice: null, task: { kind: "client_selection", needs_clarification: true, candidates: result.clients.map((c: any) => ({ id: c.id, name: c.name })) } };
    if (result.statut === "client_not_found") return { invoice_template: null, active_client: null, active_invoice: null, task: { kind: "invoice_lookup", needs_clarification: true } };
    const invoices = result.factures ?? [];
    const only = invoices.length === 1 && (result.next_offset === null || result.selection === "latest") && result.offset === 0;
    const clients = new Map<string, string>(invoices.filter((i: any) => i.client_id && i.client).map((i: any) => [i.client_id, i.client]));
    return {
      invoice_template: null,
      active_client: clients.size === 1 ? { id: [...clients.keys()][0], name: [...clients.values()][0] } : null,
      active_invoice: only ? { id: invoices[0].id, number: invoices[0].numero, client_id: invoices[0].client_id, status: invoices[0].statut } : null,
      task: { kind: "invoice_lookup", needs_clarification: !only, candidates: invoices.slice(0, 20).map((i: any) => ({ id: i.id, number: i.numero })) },
    };
  }
  if (name === "get_financial_summary" && result.au) return {
    financial_period: { period: result.periode, date_from: result.du, date_to: result.au, comparison: result.comparaison ? { date_from: result.comparaison.periode_reference.du, date_to: result.comparaison.periode_reference.au } : null },
    task: { kind: "financial_analysis" },
  };
  return null;
}

// Draft request parameters, not verified business facts or stored totals.
export function pendingInvoiceRequest(input: Record<string, unknown>, mode: "create" | "preview"): NonNullable<ConversationContext["pending_invoice"]> {
  const safe: Record<string, unknown> = {};
  for (const field of ["client_name", "description", "amount_basis", "due_date", "reuse_action_id", "reuse_invoice_id", "discount_type", "discount_mode", "vat_treatment"]) if (typeof input[field] === "string" && input[field].length <= 500) safe[field] = input[field];
  for (const field of ["amount", "quantity", "tax_rate", "discount_value"]) if (typeof input[field] === "number" && Number.isFinite(input[field])) safe[field] = input[field];
  if (Array.isArray(input.items) && input.items.length <= 30) {
    safe.items = input.items.filter(i => i && typeof i.description === "string" && i.description.length <= 500 && Number.isFinite(i.quantity) && Number.isFinite(i.unit_price)).map(i => ({ description: i.description, quantity: i.quantity, unit_price: i.unit_price, ...(Number.isFinite(i.tva_rate) ? { tva_rate: i.tva_rate } : {}) }));
  }
  return { mode, input: safe };
}
