import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ admin: vi.fn(), receivables: vi.fn(), can: vi.fn(), plan: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/customer-receivables.server", () => ({ getCustomerReceivables: mocks.receivables }));
vi.mock("@/lib/customer-receivables", async () => import("./customer-receivables"));
vi.mock("@/lib/api-plan", () => ({ requirePlanFeature: mocks.plan }));
vi.mock("@/lib/rbac", () => ({ can: mocks.can }));
vi.mock("@/lib/accounting-engine", async () => import("./accounting-engine"));
vi.mock("@/lib/document-numbers", () => ({ getNextInvoiceDocumentNumber: async () => "AV-2026-0001" }));
import { commitCorrection, inspectCorrection } from "./chat-corrections.server";
import type { CorrectionPreview, WorkflowAction } from "./chat-workflows";
const scope = { actorId: "actor", ownerId: "owner", companyId: "company", dossierId: null, conversationId: "conversation", turnAt: "2026-11-03T12:00:00Z" };
let invoice: Record<string, any>;
function from(table: string) {
  const filters: Array<(row: Record<string, any>) => boolean> = [];
  const q = { select: () => q, eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return q; }, is: (key: string, value: unknown) => { filters.push(row => (row[key] ?? null) === value); return q; }, maybeSingle: async () => { const row = table === "invoices" ? invoice : table === "companies" ? { id: "company", user_id: "owner", accounting_settings: {} } : { id: "dossier", fiduciaire_user_id: "owner", accounting_settings: {} }; return { data: filters.every(f => f(row)) ? row : null, error: null }; } };
  return q;
}
beforeEach(() => {
  vi.clearAllMocks(); mocks.can.mockResolvedValue(true); mocks.plan.mockResolvedValue({ response: null });
  invoice = { id: "invoice", user_id: "owner", dossier_id: null, client_id: "client", clients: { name: "Atlas" }, invoice_type: "facture", status: "sent", currency: "MAD", invoice_number: "F1", updated_at: "2026-11-03T10:00:00Z", issue_date: "2026-11-01", due_date: "2026-12-15", tax_rate: 20, subtotal: 6000, tax_amount: 1200, total: 7200, items: [{ description: "Conseil", quantity: 3, unit_price: 2000, amount: 6000, tva_rate: 20 }] };
  mocks.admin.mockReturnValue({ from, rpc: mocks.rpc });
  mocks.receivables.mockResolvedValue({ status: "ok", invoices: [{ id: "invoice", received: 0, credited: 0, remaining: 7200 }] });
});
function action(payload: CorrectionPreview): WorkflowAction & { payload: CorrectionPreview } {
  return { id: "correction", conversation_id: "conversation", dossier_id: null, kind: "invoice_correction", status: "pending", payload, result: null, created_at: "2026-11-03", updated_at: "2026-11-03", expires_at: null };
}
describe("correction preparation and existing accounting engine", () => {
  it("inspects without creating a proposal or mutating anything when the error is unspecified", async () => {
    const result = await inspectCorrection({ invoice_id: "invoice" }, scope);
    expect(result.details).toMatchObject({ statut: "correction_details_required" });
    expect(result.payload).toBeUndefined(); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("prepares the day reduction and a separate excess-payment amount", async () => {
    mocks.receivables.mockResolvedValue({ status: "ok", invoices: [{ id: "invoice", received: 7200, credited: 0, remaining: 0 }] });
    const { payload } = await inspectCorrection({ invoice_id: "invoice", quantity: 2 }, scope);
    expect(payload).toMatchObject({ mode: "credit_note", total: 2400, corrected_total: 4800, remaining_after: 0, excess_payment: 2400 });
    expect(invoice.total).toBe(7200); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("pauses for existing credit notes rather than automatically crediting the same error twice", async () => {
    mocks.receivables.mockResolvedValue({ status: "ok", invoices: [{ id: "invoice", received: 0, credited: 2400, remaining: 4800 }] });
    const result = await inspectCorrection({ invoice_id: "invoice", quantity: 2 }, scope);
    expect(result.details).toMatchObject({ statut: "correction_clarification_required" }); expect(result.payload).toBeUndefined();
  });
  it("checks source scope, accounting permission and the credit-note plan feature", async () => {
    await expect(inspectCorrection({ invoice_id: "invoice", quantity: 2 }, { ...scope, dossierId: "other" })).rejects.toThrow("introuvable");
    mocks.can.mockResolvedValue(false);
    await expect(inspectCorrection({ invoice_id: "invoice", quantity: 2 }, scope)).rejects.toThrow("permission");
    mocks.can.mockResolvedValue(true); mocks.plan.mockResolvedValue({ response: new Response("Forbidden", { status: 403 }) });
    await expect(inspectCorrection({ invoice_id: "invoice", quantity: 2 }, scope)).rejects.toThrow("forfait");
  });
  it("uses balanced credit-note journal entries from Mohasib's real accounting engine", async () => {
    const { payload } = await inspectCorrection({ invoice_id: "invoice", quantity: 2 }, scope);
    const prepared = action(payload!);
    mocks.rpc.mockResolvedValue({ data: { ...prepared, status: "completed", result: { invoice_id: "correction", number: "AV-2026-0001", issued: true } }, error: null });
    const result = await commitCorrection(prepared, scope);
    expect(result.status).toBe("completed");
    const [name, args] = mocks.rpc.mock.calls[0];
    expect(name).toBe("confirm_chat_invoice_correction");
    expect(args.p_entries.map(({ debit, credit }: { debit: string; credit: string }) => [debit, credit]).sort()).toEqual([
      ["0.00000000", "2400.00000000"],
      ["2000.00000000", "0.00000000"],
      ["400.00000000", "0.00000000"],
    ]);
    expect(args.p_entries.every((row: any) => row.source_type === "avoir_client" && row.source_id === "correction")).toBe(true);
    expect(invoice).toMatchObject({ total: 7200, items: [{ quantity: 3 }] });
  });
  it("corrects a draft through the atomic RPC without credit issuance or journal entries", async () => {
    invoice.status = "draft";
    const { payload } = await inspectCorrection({ invoice_id: "invoice", quantity: 2 }, scope);
    mocks.rpc.mockResolvedValue({ data: { ...action(payload!), status: "completed", result: { invoice_id: "invoice" } }, error: null });
    await commitCorrection(action(payload!), scope);
    expect(mocks.rpc).toHaveBeenCalledWith("confirm_chat_invoice_correction", expect.objectContaining({ p_entries: null, p_credit_number: null }));
    expect(mocks.plan).not.toHaveBeenCalled();
  });
  it("supports a due-date-only draft correction without silently rewriting an issued due date", async () => {
    invoice.status = "draft";
    const draft = await inspectCorrection({ invoice_id: "invoice", due_date: "2026-12-31" }, scope);
    expect(draft.payload).toMatchObject({ mode: "draft_update", due_date: "2026-12-31", total: 7200 });
    invoice.status = "sent";
    const issued = await inspectCorrection({ invoice_id: "invoice", due_date: "2026-12-31", quantity: 2 }, scope);
    expect(issued.details).toMatchObject({ statut: "correction_clarification_required" }); expect(issued.payload).toBeUndefined();
  });
  it("returns a completed receipt without issuing another credit note", async () => {
    const { payload } = await inspectCorrection({ invoice_id: "invoice", quantity: 2 }, scope);
    const done = { ...action(payload!), status: "completed" as const, result: { invoice_id: "credit", number: "AV-2026-0001", issued: true } };
    expect(await commitCorrection(done, scope)).toEqual(done);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("does not report success for a stale source or failed atomic operation", async () => {
    const { payload } = await inspectCorrection({ invoice_id: "invoice", quantity: 2 }, scope);
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "correction_source_changed" } });
    await expect(commitCorrection(action(payload!), scope)).rejects.toThrow("correction_source_changed");
    expect(invoice.total).toBe(7200);
  });
});
