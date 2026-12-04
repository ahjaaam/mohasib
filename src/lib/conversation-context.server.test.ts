import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ admin: vi.fn(), user: vi.fn(), can: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.user }));
vi.mock("@/lib/rbac", () => ({ can: mocks.can }));
import { contextFromTool, pendingInvoiceRequest } from "./conversation-context";
import { loadConversationContext, rememberConversationContext, type ConversationScope } from "./conversation-context.server";
import type { WorkflowAction } from "./chat-workflows";
type Row = Record<string, any>;
const scope: ConversationScope = { actorId: "actor", ownerId: "owner", companyId: "company", dossierId: null, conversationId: "conversation", turnAt: "2026-11-03T12:00:00Z" };
const action: WorkflowAction = { id: "source", conversation_id: "conversation", dossier_id: null, kind: "invoice_draft", status: "completed", created_at: "2026-11-03T10:00:00Z", updated_at: "2026-11-03T10:00:00Z", expires_at: null, result: { invoice_id: "invoice", number: "F1", issued: true }, payload: { kind: "invoice_draft", client_id: "client", client_name: "Atlas", client_email: null, issue_date: "2026-11-03", due_date: "2026-12-15", tax_rate: 20, subtotal: 6000, tax_amount: 1200, total: 7200, items: [{ description: "Conseil", quantity: 3, unit_price: 2000, amount: 6000, tva_rate: 20 }] } };
let tables: Record<string, Row[]>;
let unavailable: boolean;
function from(table: string) {
  const filters: Array<(row: Row) => boolean> = [];
  const query = {
    select: () => query,
    eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return query; },
    is: (key: string, value: unknown) => { filters.push(row => (row[key] ?? null) === value); return query; },
    maybeSingle: async () => ({ data: unavailable && table === "chat_conversation_context" ? null : structuredClone((tables[table] ?? []).find(row => filters.every(f => f(row))) ?? null), error: unavailable && table === "chat_conversation_context" ? { message: "Missing table" } : null }),
  };
  return query;
}
beforeEach(() => {
  vi.clearAllMocks(); unavailable = false;
  tables = { chat_conversation_context: [], clients: [{ id: "client", name: "Atlas", user_id: "owner", dossier_id: null }], invoices: [{ id: "invoice", invoice_number: "F1", client_id: "client", user_id: "owner", dossier_id: null, status: "sent", invoice_type: "facture", currency: "MAD", tax_rate: 20, due_date: "2026-12-15", items: [{ description: "Conseil", quantity: 3, unit_price: 2000 }], clients: { name: "Atlas" } }], chat_workflow_actions: [{ ...action, actor_id: "actor", owner_id: "owner", company_id: "company" }] };
  mocks.can.mockResolvedValue(true);
  mocks.user.mockResolvedValue({ from });
  mocks.admin.mockReturnValue({ from, rpc: async (_name: string, p: Row) => {
    if (unavailable) return { error: { message: "Missing RPC" }, data: null };
    let row = tables.chat_conversation_context.find(row => row.scope_key === p.p_scope_key);
    if (!row) {
      row = { scope_key: p.p_scope_key, actor_id: p.p_actor_id, owner_id: p.p_owner_id, company_id: p.p_company_id, dossier_id: p.p_dossier_id, conversation_id: p.p_conversation_id, state: {}, turn_at: p.p_turn_at };
      tables.chat_conversation_context.push(row);
    }
    if (row.turn_at <= p.p_turn_at) Object.assign(row, { state: { ...row.state, ...p.p_patch }, turn_at: p.p_turn_at, updated_at: "2026-11-03T12:10:00Z" });
    return { error: null, data: structuredClone(row.state) };
  } });
});
describe("durable scoped conversation context", () => {
  it("persists verified workflow details and reloads them without source chat messages", async () => {
    const patch = contextFromTool("create_invoice", { action })!;
    expect(await rememberConversationContext(scope, patch)).toBe(true);
    const loaded = await loadConversationContext(scope, []);
    expect(loaded.state).toMatchObject({ active_client: { id: "client", name: "Atlas" }, active_invoice: { id: "invoice", status: "sent" }, invoice_template: { source_invoice_id: "invoice", items: [{ description: "Conseil", quantity: 3, unit_price: 2000 }] } });
    expect(loaded.state).not.toHaveProperty("total");
  });
  it("does not leak a conversation context across actor, owner, company or dossier", async () => {
    await rememberConversationContext(scope, contextFromTool("create_invoice", { action })!);
    for (const other of [{ actorId: "other" }, { ownerId: "other" }, { companyId: "other" }, { dossierId: "other" }, { conversationId: "other" }]) {
      expect((await loadConversationContext({ ...scope, ...other }, [])).state).toEqual({});
    }
  });
  it("revalidates record ownership, deleted source actions and revoked read access", async () => {
    await rememberConversationContext(scope, contextFromTool("create_invoice", { action })!);
    tables.invoices[0].user_id = "other";
    tables.clients[0].dossier_id = "other";
    tables.chat_workflow_actions[0].status = "cancelled";
    expect((await loadConversationContext(scope, [])).state).toMatchObject({ active_client: null, active_invoice: null, invoice_template: null });
    mocks.can.mockResolvedValue(false);
    expect((await loadConversationContext(scope, [])).state).toEqual({});
  });
  it("does not replace a newer task with a late response from an older turn", async () => {
    await rememberConversationContext(scope, { task: { kind: "financial_analysis" } });
    await rememberConversationContext({ ...scope, turnAt: "2026-11-03T11:00:00Z" }, { task: { kind: "invoice_creation" } });
    expect((await loadConversationContext(scope, [])).state.task?.kind).toBe("financial_analysis");
  });
  it("bootstraps older conversations from persisted actions if migration is unavailable", async () => {
    unavailable = true;
    const loaded = await loadConversationContext(scope, [action]);
    expect(loaded.persisted).toBe(false);
    expect(loaded.state.invoice_template?.source_invoice_id).toBe("invoice");
    expect(await rememberConversationContext(scope, {})).toBe(false);
  });
  it("keeps a pending preview invoice through client creation without promoting it to issuance", async () => {
    const pending = pendingInvoiceRequest({ client_name: "Boost Market", amount: 6000, tax_rate: 20, due_date: "2026-12-15", user_id: "injected", total: 1 }, "preview");
    await rememberConversationContext(scope, contextFromTool("create_invoice_draft", { statut: "client_details_required", pending_invoice: pending })!);
    await rememberConversationContext(scope, contextFromTool("create_client", { statut: "client_created", client: { id: "client", name: "Atlas" } })!);
    const loaded = await loadConversationContext(scope, []);
    expect(loaded.state.pending_invoice).toEqual({ mode: "preview", input: { client_name: "Boost Market", amount: 6000, tax_rate: 20, due_date: "2026-12-15" } });
    expect(loaded.state.active_client).toMatchObject({ id: "client" });
  });
  it("remembers periods, but never caches financial totals", async () => {
    const patch = contextFromTool("get_financial_summary", { periode: "custom", du: "2026-09-01", au: "2026-09-30", entrees_enregistrees: 999, comparaison: { periode_reference: { du: "2026-08-01", au: "2026-08-31" } } })!;
    await rememberConversationContext(scope, patch);
    const loaded = await loadConversationContext(scope, []);
    expect(loaded.state.financial_period).toMatchObject({ date_from: "2026-09-01", comparison: { date_from: "2026-08-01" } });
    expect(JSON.stringify(loaded.state)).not.toContain("999");
  });
  it("keeps an explicitly selected latest invoice active despite additional older results", () => {
    const state = contextFromTool("list_invoices", { factures: [{ id: "one", numero: "F1", client_id: "client", client: "Atlas" }], offset: 0, next_offset: 1, selection: "latest" });
    expect(state).toMatchObject({ active_invoice: { id: "one" }, task: { needs_clarification: false } });
  });
  it("retains discount and mixed VAT parameters for pending clients and follow-up invoices", async () => {
    const pending = pendingInvoiceRequest({ client_name: "Nova", items: [{ description: "Service", quantity: 1, unit_price: 100, tva_rate: 10 }], discount_type: "remise_commerciale", discount_mode: "amount", discount_value: 10, vat_treatment: "out_of_scope" }, "create");
    expect(pending.input).toMatchObject({ discount_type: "remise_commerciale", discount_mode: "amount", discount_value: 10, vat_treatment: "out_of_scope", items: [{ tva_rate: 10 }] });
    Object.assign(tables.invoices[0], { tax_rate: 15, discount_type: "remise_commerciale", discount_mode: "percent", discount_value: 10, discount_amount: 20, items: [{ description: "A", quantity: 1, unit_price: 100, tva_rate: 20 }, { description: "B", quantity: 1, unit_price: 100, tva_rate: 10 }] });
    await rememberConversationContext(scope, contextFromTool("create_invoice", { action })!);
    const loaded = await loadConversationContext(scope, []);
    expect(loaded.state.invoice_template).toMatchObject({ discount_value: 10, discount_mode: "percent", items: [{ tva_rate: 20 }, { tva_rate: 10 }] });
  });
  it("refreshes invoice template prices from the actual invoice before a follow-up", async () => {
    await rememberConversationContext(scope, contextFromTool("create_invoice", { action })!);
    Object.assign(tables.invoices[0], { invoice_type: "facture", currency: "MAD", tax_rate: 20, due_date: "2026-12-15", clients: { name: "Atlas" }, items: [{ description: "Conseil actualisé", quantity: 3, unit_price: 2500 }] });
    const loaded = await loadConversationContext(scope, []);
    expect(loaded.state.invoice_template).toMatchObject({ source_invoice_id: "invoice", items: [{ unit_price: 2500 }] });
  });
  it("does not mark an ambiguous lookup as a single active invoice", () => {
    const state = contextFromTool("list_invoices", { factures: [{ id: "one", numero: "F1", client_id: "client", client: "Atlas" }, { id: "two", numero: "F2", client_id: "client", client: "Atlas" }], offset: 0, next_offset: null });
    expect(state).toMatchObject({ active_client: { id: "client" }, active_invoice: null, task: { needs_clarification: true } });
  });
});
