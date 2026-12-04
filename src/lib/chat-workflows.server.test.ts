import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ inspectCorrection: vi.fn(), commitCorrection: vi.fn(), admin: vi.fn(), userDb: vi.fn(), can: vi.fn(), receivables: vi.fn(), send: vi.fn(), choices: vi.fn(), mohasib: vi.fn(), delivery: vi.fn(), pdf: vi.fn(), book: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/chat-corrections.server", () => ({ inspectCorrection: mocks.inspectCorrection, commitCorrection: mocks.commitCorrection }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.userDb }));
vi.mock("@/lib/account-owner", () => ({ resolveAccountOwnerId: async () => "owner" }));
vi.mock("@/lib/rbac", () => ({ can: mocks.can }));
vi.mock("@/lib/chat-agent", async () => import("./chat-agent"));
vi.mock("@/lib/customer-receivables", async () => import("./customer-receivables"));
vi.mock("@/lib/customer-receivables.server", () => ({ getCustomerReceivables: mocks.receivables }));
vi.mock("@/lib/document-numbers", () => ({ getInvoiceNumberPrefix: async () => "FAC", getNextInvoiceDocumentNumber: async () => "FAC-2026-0042" }));
vi.mock("@/lib/audit", () => ({ createVersion: vi.fn(), logAudit: mocks.audit }));
vi.mock("@/lib/request-meta", () => ({ getRequestMeta: () => ({}) }));
vi.mock("@/lib/business-email.server", () => ({
  getEmailSenderChoices: mocks.choices,
  getMohasibSenderChoice: mocks.mohasib,
  prepareEmailDelivery: mocks.delivery,
  EmailDeliveryError: class extends Error { constructor(message: string, public status = 503, public uncertain = false) { super(message); } },
}));
vi.mock("@/app/api/invoices/[id]/pdf/route", () => ({ GET: mocks.pdf }));
import { createChatClient } from "./chat-clients.server";
import { EmailDeliveryError } from "@/lib/business-email.server";
vi.mock("@/app/api/accounting/book/route", () => ({ POST: mocks.book }));
import { actOnWorkflow, prepareInvoiceCorrection, createIssuedInvoice, reuseInvoiceDetails, resumeInvoiceCreation, listWorkflowActions, prepareWorkflow } from "./chat-workflows.server";

// In-memory DB implements conditional updates, so tests exercise the actual
// server authorization/claim flow rather than stubbing the workflow itself.
type Row = Record<string, any>;
let tables: Record<string, Row[]>;
let actor: string | null;
let queryError: string | null;
let receiptFails: boolean;
let paymentBalance: number;
let paymentRpcError: string | null;
let paymentResponseLost: boolean;
function from(table: string) {
  const filters: Array<(row: Row) => boolean> = [];
  let mode = "select", values: Row = {}, insertion: Row[] = [];
  let offset = 0, count = Infinity;
  const run = () => {
    if (queryError === table) return { data: null, error: { message: "Database unavailable" } };
    const rows = tables[table] ??= [];
    let selected: Row[];
    if (mode === "insert") {
      selected = insertion.map((row) => ({ id: crypto.randomUUID(), status: "pending", created_at: new Date().toISOString(), updated_at: new Date().toISOString(), expires_at: new Date(Date.now() + 3600000).toISOString(), result: null, ...row }));
      if (selected.some(row => rows.some(existing => existing.id === row.id))) return { data: null, error: { message: "Duplicate primary key", code: "23505" } };
      rows.push(...selected);
    } else {
      selected = rows.filter((row) => filters.every((filter) => filter(row))).slice(offset, offset + count);
      if (mode === "update") selected.forEach((row) => Object.assign(row, values));
    }
    return { data: structuredClone(selected), error: null };
  };
  const query = {
    select: () => query,
    eq: (column: string, value: unknown) => { filters.push((row) => (column.startsWith("payload->>") ? String(row.payload?.[column.slice(10)]) : row[column]) === value); return query; },
    neq: (column: string, value: unknown) => { filters.push((row) => row[column] !== value); return query; },
    is: (column: string, value: unknown) => { filters.push((row) => (row[column] ?? null) === value); return query; },
    order: () => query,
    limit: (limit: number) => { count = limit; return query; },
    range: (start: number, end: number) => { offset = start; count = end - start + 1; return query; },
    insert: (input: Row | Row[]) => { mode = "insert"; insertion = Array.isArray(input) ? input : [input]; return query; },
    update: (input: Row) => { mode = "update"; values = input; return query; },
    maybeSingle: async () => { const result = run(); return { ...result, data: result.data?.[0] ?? null }; },
    single: async () => { const result = run(); return { ...result, data: result.data?.[0] ?? null }; },
    then: <T>(resolve: (result: ReturnType<typeof run>) => T) => Promise.resolve(run()).then(resolve),
  };
  return query;
}
const request = () => new Request("https://app.mohasibai.com/api/chat/actions/id", { method: "POST" });
const invoiceInput = { client_name: "Atlas", items: [{ description: "Conseil", quantity: 3, unit_price: 2000 }] };
function currentReceivables(remaining = 500) {
  return { status: "ok", as_of: "2026-11-02", invoices: remaining ? [{ id: "invoice-1", client_id: "client", invoice_number: "F1", remaining, received: 1000 - remaining, credited: 100, due_date: "2026-10-01", overdue: true }] : [] };
}
beforeEach(() => {
  vi.clearAllMocks(); actor = "actor"; queryError = null; receiptFails = false; paymentBalance = 800; paymentRpcError = null; paymentResponseLost = false;
  vi.stubEnv("RESEND_API_KEY", "re_test_fake");
  tables = {
    companies: [{ id: "company", user_id: "owner", raison_sociale: "Société", tva_assujetti: true, invoice_payment_delay: "30 jours" }],
    chat_conversations: [{ id: "conversation", user_id: "actor" }],
    clients: [{ id: "client", user_id: "owner", dossier_id: null, name: "Atlas", email: "atlas@example.com" }],
    user_memberships: [], invoices: [], invoice_payments: [], chat_workflow_actions: [],
    dossiers: [{ id: "dossier", fiduciaire_user_id: "owner", raison_sociale: "Dossier Atlas", taux_tva_defaut: 10 }],
  };
  mocks.userDb.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: actor ? { id: actor, email: "actor@example.com" } : null } }) }, from });
  mocks.admin.mockReturnValue({ from, rpc: async (_name: string, input: Row) => {
    if (_name === "confirm_chat_invoice_payment") {
      const action = tables.chat_workflow_actions.find(row => row.id === input.p_action_id && row.actor_id === input.p_actor_id);
      if (!action) return { data: null, error: { message: "payment_action_not_found" } };
      if (action.status === "completed") return { data: structuredClone(action), error: null };
      if (paymentRpcError) return { data: null, error: { message: paymentRpcError } };
      if (action.payload.remaining_before !== paymentBalance) return { data: null, error: { message: "payment_balance_changed" } };
      paymentBalance -= action.payload.amount;
      const payment = { id: crypto.randomUUID(), request_id: action.id, invoice_id: action.payload.invoice_id, montant: action.payload.amount };
      tables.invoice_payments.push(payment);
      Object.assign(action, { status: "completed", result: { invoice_id: action.payload.invoice_id, number: action.payload.invoice_number, payment_id: payment.id, amount: payment.montant, remaining_after: paymentBalance, invoice_status: paymentBalance === 0 ? "paid" : "partiellement_payee" } });
      if (paymentResponseLost) { paymentResponseLost = false; return { data: null, error: { message: "Network response lost" } }; }
      return { data: structuredClone(action), error: null };
    }
    if (receiptFails) return { data: null, error: { message: "Receipt unavailable" } };
    const action = tables.chat_workflow_actions.find((row) => row.id === input.p_action_id && row.actor_id === input.p_actor_id);
    if (action && action.status === "processing") Object.assign(action, { status: "completed", result: input.p_result });
    return { data: structuredClone(action), error: null };
  } });
  mocks.can.mockResolvedValue(true);
  mocks.book.mockImplementation(async (request: Request) => {
    const body = await request.clone().json();
    const invoice = tables.invoices.find((row) => row.id === body.invoiceId);
    if (invoice) invoice.status = "sent";
    return Response.json({ ok: true });
  });
  mocks.mohasib.mockResolvedValue({ id: "mohasib", email: "noreply@mohasibai.com", available: true, reply_to: "actor@example.com" });
  mocks.choices.mockResolvedValue([{ id: "mohasib", email: "noreply@mohasibai.com", available: true, reply_to: "actor@example.com" }]);
  mocks.receivables.mockResolvedValue(currentReceivables());
  mocks.send.mockResolvedValue({ email_id: "email-123", sender: "noreply@mohasibai.com", sender_provider: "mohasib", reference_type: "provider" });
  mocks.delivery.mockImplementation(async (_ctx, sender, email) => {
    if (!process.env.RESEND_API_KEY) throw new EmailDeliveryError("Service non configuré", 503);
    if (sender !== "mohasib" || email !== "noreply@mohasibai.com") throw new EmailDeliveryError("Choisissez un expéditeur", 409);
    return { choice: { id: "mohasib", email, available: true }, send: mocks.send };
  });
  mocks.pdf.mockResolvedValue(new Response("PDF", { headers: { "Content-Type": "application/pdf" } }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("direct invoice creation", () => {
  it("creates and issues the real invoice and persists its final PDF receipt without a preview click", async () => {
    const action = await createIssuedInvoice({ ...invoiceInput, due_date: "2026-12-15", tax_rate: 20 }, "conversation", null, request());
    expect(action.status).toBe("completed");
    expect(action.result).toMatchObject({ issued: true, invoice_id: action.id, number: "FAC-2026-0042", pdf_url: `/api/invoices/${action.id}/pdf` });
    expect(tables.invoices).toHaveLength(1);
    expect(tables.invoices[0]).toMatchObject({ status: "sent", total: 7200, subtotal: 6000, tax_amount: 1200, due_date: "2026-12-15" });
    const bookingRequest = mocks.book.mock.calls[0][0] as Request;
    expect(await bookingRequest.clone().json()).toMatchObject({ type: "invoice", invoiceId: action.id, finalizeDraft: true });
    const history = await listWorkflowActions("conversation", null);
    expect(history[0].result?.issued).toBe(true);
    await actOnWorkflow(action.id, "confirm", {}, request());
    expect(mocks.book).toHaveBeenCalledTimes(1);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("denies issuance permission before saving or allocating a number", async () => {
    mocks.can.mockImplementation(async (_scope, resource) => resource !== "accounting");
    await expect(createIssuedInvoice(invoiceInput, "conversation", null, request())).rejects.toThrow("permission");
    expect(tables.invoices).toHaveLength(0);
    expect(tables.chat_workflow_actions).toHaveLength(0);
    expect(mocks.book).not.toHaveBeenCalled();
  });
  it("retains the same invoice for retry after a period lock and never claims it is issued", async () => {
    mocks.book.mockResolvedValueOnce(Response.json({ message: "Période verrouillée" }, { status: 409 }));
    const action = await createIssuedInvoice(invoiceInput, "conversation", null, request());
    expect(action.status).toBe("pending");
    expect(action.result).toBeNull();
    expect(action.notice).toContain("Période verrouillée");
    expect(tables.invoices).toHaveLength(1);
    expect(tables.invoices[0].status).toBe("draft");
    const retried = await actOnWorkflow(action.id, "confirm", {}, request());
    expect(retried.result?.issued).toBe(true);
    expect(tables.invoices).toHaveLength(1);
  });
  it("reuses the same durable creation identity across separate requests", async () => {
    const first = await createIssuedInvoice(invoiceInput, "conversation", null, request());
    const second = await createIssuedInvoice(invoiceInput, "conversation", null, request());
    expect(second.id).toBe(first.id);
    expect(second.result).toEqual(first.result);
    expect(tables.invoices).toHaveLength(1);
    expect(tables.chat_workflow_actions).toHaveLength(1);
    expect(mocks.book).toHaveBeenCalledTimes(1);
  });
  it("recovers a missing receipt after issuance, then returns the same PDF", async () => {
    receiptFails = true;
    const first = await createIssuedInvoice(invoiceInput, "conversation", null, request());
    expect(tables.chat_workflow_actions[0].status).toBe("processing");
    receiptFails = false;
    const recovered = await resumeInvoiceCreation(undefined, "conversation", null, request());
    expect(recovered.id).toBe(first.id);
    expect(recovered.result?.pdf_url).toBe(first.result?.pdf_url);
    expect(tables.chat_workflow_actions[0].status).toBe("completed");
    expect(tables.invoices).toHaveLength(1);
    expect(mocks.book).toHaveBeenCalledTimes(1);
  });
  it("resumes a processing action whose invoice was never inserted, without resetting its claim", async () => {
    mocks.book.mockResolvedValueOnce(Response.json({ error: "Unavailable" }, { status: 503 }));
    const first = await createIssuedInvoice(invoiceInput, "conversation", null, request());
    tables.invoices = [];
    tables.chat_workflow_actions[0].status = "processing";
    const recovered = await resumeInvoiceCreation(first.id, "conversation", null, request());
    expect(recovered.status).toBe("completed");
    expect(tables.invoices).toHaveLength(1);
    expect(tables.invoices[0].id).toBe(first.id);
  });
  it("resumes saved data after a date rollover and legacy expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-03T12:00:00Z"));
    mocks.book.mockResolvedValueOnce(Response.json({ error: "Période verrouillée" }, { status: 409 }));
    const first = await createIssuedInvoice(invoiceInput, "conversation", null, request());
    tables.chat_workflow_actions[0].expires_at = "2000-01-01";
    vi.setSystemTime(new Date("2026-11-04T12:00:00Z"));
    const recovered = await resumeInvoiceCreation(first.id, "conversation", null, request());
    expect(recovered.status).toBe("completed");
    expect(recovered.payload).toEqual(first.payload);
    expect(recovered.expires_at).toBeNull();
    expect(tables.invoices).toHaveLength(1);
  });
  it("allows an explicitly requested second invoice but deduplicates retransmission of that request", async () => {
    const first = await createIssuedInvoice(invoiceInput, "conversation", null, request());
    const another = await createIssuedInvoice(invoiceInput, "conversation", null, request(), { newInvoice: true, requestKey: "second-request" });
    const replay = await createIssuedInvoice(invoiceInput, "conversation", null, request(), { newInvoice: true, requestKey: "second-request" });
    expect(another.id).not.toBe(first.id);
    expect(replay.id).toBe(another.id);
    expect(tables.invoices).toHaveLength(2);
  });
  it("does not resume another actor, dossier, conversation, or an unconfirmed preview", async () => {
    const action = await createIssuedInvoice(invoiceInput, "conversation", null, request());
    await expect(resumeInvoiceCreation(action.id, "conversation", "dossier", request())).rejects.toThrow("introuvable");
    tables.chat_conversations.push({ id: "other-conversation", user_id: "actor" });
    await expect(resumeInvoiceCreation(action.id, "other-conversation", null, request())).rejects.toThrow("introuvable");
    tables.chat_workflow_actions[0].actor_id = "other";
    await expect(resumeInvoiceCreation(action.id, "conversation", null, request())).rejects.toThrow("introuvable");
    const preview = await prepareWorkflow("invoice_draft", invoiceInput, "conversation", null);
    await expect(resumeInvoiceCreation(preview.id, "conversation", null, request())).rejects.toThrow("introuvable");
  });
  it("rechecks permissions on recovery and never retries email actions", async () => {
    const invoice = await createIssuedInvoice(invoiceInput, "conversation", null, request());
    mocks.can.mockImplementation(async (_scope, resource) => resource !== "accounting");
    await expect(resumeInvoiceCreation(invoice.id, "conversation", null, request())).rejects.toThrow("permission");
    mocks.can.mockResolvedValue(true);
    const email = await prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null);
    await expect(resumeInvoiceCreation(email.id, "conversation", null, request())).rejects.toThrow("introuvable");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps concurrent creation requests on one invoice and one action", async () => {
    const outcomes = await Promise.all([createIssuedInvoice(invoiceInput, "conversation", null, request()), createIssuedInvoice(invoiceInput, "conversation", null, request())]);
    expect(outcomes[0].id).toBe(outcomes[1].id);
    expect(tables.chat_workflow_actions).toHaveLength(1);
    expect(tables.invoices).toHaveLength(1);
    const recovered = await resumeInvoiceCreation(outcomes[0].id, "conversation", null, request());
    expect(recovered.status).toBe("completed");
  });
  it("preserves dossier scope when issuing", async () => {
    tables.clients[0].dossier_id = "dossier";
    const action = await createIssuedInvoice(invoiceInput, "conversation", "dossier", request());
    expect(tables.invoices[0].dossier_id).toBe("dossier");
    expect(action.result?.href).toContain("/dossiers/dossier/");
    expect(await (mocks.book.mock.calls[0][0] as Request).clone().json()).toMatchObject({ dossierId: "dossier" });
  });
});

describe("reviewed invoice correction authorization", () => {
  const payload = { kind: "invoice_correction", mode: "credit_note", invoice_id: "original", invoice_number: "F1", client_id: "client", client_name: "Atlas", source_updated_at: "v1", source_status: "sent", reason: "Erreur de facturation", issue_date: "2026-11-03", due_date: null, vat_treatment: null, original_total: 7200, corrected_total: 4800, corrected_items: [], items: [], subtotal: 2000, tax_rate: 20, tax_amount: 400, total: 2400, received: 0, credited_before: 0, remaining_before: 7200, remaining_after: 4800, excess_payment: 0 };
  it("prepares without applying and only confirms the immutable saved correction", async () => {
    mocks.inspectCorrection.mockResolvedValue({ payload });
    const prepared = await prepareInvoiceCorrection({ invoice_id: "original", quantity: 2 }, "conversation", null);
    const action = prepared.action as import("./chat-workflows").WorkflowAction;
    expect(mocks.commitCorrection).not.toHaveBeenCalled();
    expect(mocks.choices).not.toHaveBeenCalled();
    mocks.commitCorrection.mockImplementation(async saved => ({ ...saved, status: "completed", result: { invoice_id: saved.id, original_invoice_id: "original", number: "AV1", issued: true } }));
    const confirmed = await actOnWorkflow(action.id, "confirm", { total: 1, invoice_id: "other" }, request());
    expect(mocks.commitCorrection.mock.calls[0][0].payload).toMatchObject({ total: 2400, invoice_id: "original" });
    expect(confirmed).not.toHaveProperty("actor_id");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("blocks revoked invoice permissions and translates a stale source without creating another action", async () => {
    mocks.inspectCorrection.mockResolvedValue({ payload });
    const prepared = await prepareInvoiceCorrection({ invoice_id: "original", quantity: 2 }, "conversation", null);
    const action = prepared.action as import("./chat-workflows").WorkflowAction;
    mocks.can.mockResolvedValue(false);
    await expect(actOnWorkflow(action.id, "confirm", {}, request())).rejects.toMatchObject({ status: 403 });
    mocks.can.mockResolvedValue(true);
    mocks.commitCorrection.mockRejectedValue(new Error("correction_source_changed"));
    await expect(actOnWorkflow(action.id, "confirm", {}, request())).rejects.toMatchObject({ status: 409 });
    expect(tables.chat_workflow_actions).toHaveLength(1);
  });
});

describe("reviewed invoice payments", () => {
  function receivables(remaining = 800) {
    return { status: "ok", as_of: "2026-11-03", invoices: [{ id: "invoice-1", invoice_number: "F1", client_id: "client", clients: { name: "Atlas" }, total: 1000, received: 900 - remaining, credited: 100, remaining, overdue: true }] };
  }
  beforeEach(() => mocks.receivables.mockResolvedValue(receivables()));
  it("prepares the exact allocation and credit-aware balance without writing a payment", async () => {
    const action = await prepareWorkflow("record_payment", { client_name: "Atlas", amount: 800, payment_method: "Virement" }, "conversation", null);
    expect(action).toMatchObject({ status: "pending", payload: { kind: "record_payment", invoice_id: "invoice-1", amount: 800, credited: 100, remaining_before: 800, remaining_after: 0 } });
    expect(tables.invoice_payments).toHaveLength(0);
    expect(mocks.choices).not.toHaveBeenCalled();
  });
  it("records only the saved amount and invoice after confirmation, once for concurrent/repeated clicks", async () => {
    const action = await prepareWorkflow("record_payment", { invoice_id: "invoice-1", amount: 800 }, "conversation", null);
    const results = await Promise.all([actOnWorkflow(action.id, "confirm", { amount: 1, invoice_id: "other" }, request()), actOnWorkflow(action.id, "confirm", {}, request())]);
    expect(results[0].result).toMatchObject({ amount: 800, invoice_id: "invoice-1", remaining_after: 0, invoice_status: "paid" });
    expect(results[1].result?.payment_id).toBe(results[0].result?.payment_id);
    expect(tables.invoice_payments).toHaveLength(1);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("recovers the committed receipt after a lost response without a second payment", async () => {
    const action = await prepareWorkflow("record_payment", { invoice_id: "invoice-1", amount: 200 }, "conversation", null);
    paymentResponseLost = true;
    await expect(actOnWorkflow(action.id, "confirm", {}, request())).rejects.toThrow("statut");
    const completed = await actOnWorkflow(action.id, "status", {}, request());
    expect(completed.status).toBe("completed");
    await actOnWorkflow(action.id, "confirm", {}, request());
    expect(tables.invoice_payments).toHaveLength(1);
  });
  it("requires a fresh confirmation if the balance changes", async () => {
    const action = await prepareWorkflow("record_payment", { invoice_id: "invoice-1", amount: 200 }, "conversation", null);
    paymentBalance = 500; mocks.receivables.mockResolvedValue(receivables(500));
    const refreshed = await actOnWorkflow(action.id, "confirm", {}, request());
    expect(refreshed.id).not.toBe(action.id);
    expect(refreshed.notice).toContain("solde a changé");
    expect(refreshed.payload).toMatchObject({ remaining_before: 500, remaining_after: 300 });
    expect(tables.invoice_payments).toHaveLength(0);
    await expect(actOnWorkflow(action.id, "confirm", {}, request())).rejects.toThrow("remplacé");
  });
  it("never guesses an allocation between several invoices", async () => {
    const data = receivables();
    data.invoices.push({ ...data.invoices[0], id: "invoice-2", invoice_number: "F2" });
    mocks.receivables.mockResolvedValue(data);
    await expect(prepareWorkflow("record_payment", { client_name: "Atlas", amount: 100 }, "conversation", null)).rejects.toThrow("Choisissez");
    expect(tables.chat_workflow_actions).toHaveLength(0);
  });
  it.each([{ amount: 801 }, { amount: -1 }, { amount: 0.001 }, { amount: 100, payment_date: "2099-01-01" }, { amount: 100, payment_date: "2026-02-30" }, { amount: 100, payment_method: "inventé" }])("rejects invalid or excessive payment: %j", async input => {
    await expect(prepareWorkflow("record_payment", { invoice_id: "invoice-1", ...input }, "conversation", null)).rejects.toThrow();
    expect(tables.invoice_payments).toHaveLength(0);
  });
  it("checks accounting permissions and period locks without requiring email-send permissions", async () => {
    mocks.can.mockImplementation(async (_scope, _resource, operation) => operation !== "send");
    const action = await prepareWorkflow("record_payment", { invoice_id: "invoice-1", amount: 100 }, "conversation", null);
    paymentRpcError = "payment_period_locked";
    await expect(actOnWorkflow(action.id, "confirm", {}, request())).rejects.toMatchObject({ status: 423 });
    mocks.can.mockImplementation(async (_scope, resource) => resource !== "accounting");
    await expect(actOnWorkflow(action.id, "confirm", {}, request())).rejects.toMatchObject({ status: 403 });
    expect(tables.invoice_payments).toHaveLength(0);
  });
  it("revises the preview without changing the invoice allocation", async () => {
    const action = await prepareWorkflow("record_payment", { invoice_id: "invoice-1", amount: 100 }, "conversation", null);
    const changed = await actOnWorkflow(action.id, "revise", { invoice_id: "other", amount: 200 }, request());
    expect(changed.payload).toMatchObject({ invoice_id: "invoice-1", amount: 200 });
    expect(tables.invoice_payments).toHaveLength(0);
  });
});

describe("new client then invoice in the same chat", () => {
  it("creates the missing client and finishes the unchanged invoice request", async () => {
    const input = { client_name: "Boost Market", items: [{ description: "Conseil", quantity: 3, unit_price: 2000 }], tax_rate: 20, due_date: "2026-12-15" };
    await expect(createIssuedInvoice(input, "conversation", null, request())).rejects.toMatchObject({ code: "client_not_found" });
    expect(tables.invoices).toHaveLength(0);
    const scope = { actorId: "actor", ownerId: "owner", companyId: "company", dossierId: null, conversationId: "conversation", turnAt: "2026-11-03T12:00:00Z" };
    const client = await createChatClient({ name: "Boost Market", email: "contact@boost.ma" }, scope, request());
    const action = await createIssuedInvoice(input, "conversation", null, request());
    expect(action.result).toMatchObject({ issued: true, pdf_url: `/api/invoices/${action.id}/pdf` });
    expect(action.payload).toMatchObject({ client_id: client.client?.id, total: 7200, due_date: "2026-12-15", items: [{ description: "Conseil", quantity: 3, unit_price: 2000 }] });
    expect(tables.clients.filter(row => row.name === "Boost Market")).toHaveLength(1);
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("server-owned invoice detail reuse", () => {
  it("changes client and quantity while preserving prices, description, VAT and due date", async () => {
    const original = await createIssuedInvoice({ ...invoiceInput, tax_rate: 20, due_date: "2026-12-15" }, "conversation", null, request());
    tables.clients.push({ id: "boost", name: "Boost Market", user_id: "owner", dossier_id: null });
    const input = await reuseInvoiceDetails({ reuse_action_id: original.id, client_name: "Boost Market", quantity: 2 }, "conversation", null);
    const next = await createIssuedInvoice(input, "conversation", null, request());
    expect(next.payload).toMatchObject({ client_id: "boost", due_date: "2026-12-15", tax_rate: 20, total: 4800, items: [{ description: "Conseil", quantity: 2, unit_price: 2000 }] });
    expect(tables.invoices).toHaveLength(2);
    expect(tables.invoices[0].total).toBe(7200);
  });
  it("reuses a scoped existing invoice by verified ID and asks about incomplete discount metadata", async () => {
    const original = await createIssuedInvoice({ ...invoiceInput, due_date: "2026-12-15" }, "conversation", null, request());
    tables.invoices[0].clients = { name: "Atlas" };
    const input = await reuseInvoiceDetails({ reuse_invoice_id: original.result!.invoice_id, quantity: 2 }, "conversation", null);
    expect(input.items).toMatchObject([{ unit_price: 2000, quantity: 2 }]);
    await expect(reuseInvoiceDetails({ reuse_invoice_id: original.result!.invoice_id }, "conversation", "dossier")).rejects.toThrow("introuvable");
    tables.invoices[0].discount_amount = 100;
    await expect(reuseInvoiceDetails({ reuse_invoice_id: original.result!.invoice_id }, "conversation", null)).rejects.toThrow("incomplets");
  });
  it("requires clarification for an ambiguous quantity on multiple lines", async () => {
    const action = await prepareWorkflow("invoice_draft", { ...invoiceInput, items: [...invoiceInput.items, { description: "Transport", quantity: 1, unit_price: 100 }] }, "conversation", null);
    await expect(reuseInvoiceDetails({ reuse_action_id: action.id, quantity: 2 }, "conversation", null)).rejects.toThrow("quelle ligne");
  });
  it("denies cross-conversation and cancelled sources", async () => {
    const action = await prepareWorkflow("invoice_draft", invoiceInput, "conversation", null);
    tables.chat_conversations.push({ id: "other", user_id: "actor" });
    await expect(reuseInvoiceDetails({ reuse_action_id: action.id }, "other", null)).rejects.toThrow("disponibles");
    tables.chat_workflow_actions[0].status = "cancelled";
    await expect(reuseInvoiceDetails({ reuse_action_id: action.id }, "conversation", null)).rejects.toThrow("disponibles");
  });
});

describe("invoice option persistence and follow-ups", () => {
  const options = { client_name: "Atlas", due_date: "2026-12-15", items: [{ description: "Conseil", quantity: 2, unit_price: 1000, tva_rate: 20 }, { description: "Service", quantity: 1, unit_price: 500, tva_rate: 10 }], discount_type: "remise_commerciale", discount_mode: "percent", discount_value: 10 };
  it("persists the actual mixed-rate and discounted invoice before issuance and deduplicates retries", async () => {
    const action = await createIssuedInvoice(options, "conversation", null, request());
    expect(action.result?.issued).toBe(true);
    expect(tables.invoices[0]).toMatchObject({ subtotal: 2500, tax_amount: 405, total: 2655, discount_amount: 250, discount_value: 10, discount_type: "remise_commerciale", items: [{ tva_rate: 20 }, { tva_rate: 10 }] });
    expect((await createIssuedInvoice(options, "conversation", null, request())).id).toBe(action.id);
    expect(tables.invoices).toHaveLength(1);
    const changed = await createIssuedInvoice({ ...options, discount_value: 20 }, "conversation", null, request());
    expect(changed.id).not.toBe(action.id);
    expect(tables.invoices).toHaveLength(2);
  });
  it("reuses live mixed VAT and discount metadata and can remove a discount explicitly", async () => {
    const action = await createIssuedInvoice(options, "conversation", null, request());
    tables.invoices[0].clients = { name: "Atlas" };
    const input = await reuseInvoiceDetails({ reuse_invoice_id: action.result!.invoice_id }, "conversation", null);
    const reused = await prepareWorkflow("invoice_draft", input, "conversation", null);
    expect(reused.payload).toMatchObject({ total: 2655, discount_value: 10, items: [{ tva_rate: 20 }, { tva_rate: 10 }] });
    const removed = await actOnWorkflow(reused.id, "revise", { discount_type: "none" }, request());
    expect(removed.payload).toMatchObject({ total: 2950, tax_amount: 450 });
    expect((removed.payload as any).discount_amount).toBeUndefined();
  });
  it("preserves discount and per-line rates when editing the due date", async () => {
    const action = await prepareWorkflow("invoice_draft", options, "conversation", null);
    const revised = await actOnWorkflow(action.id, "revise", { due_date: "2026-12-20" }, request());
    expect(revised.payload).toMatchObject({ due_date: "2026-12-20", total: 2655, discount_value: 10, items: [{ tva_rate: 20 }, { tva_rate: 10 }] });
  });
  it("asks about zero VAT before creating anything and persists the supplied treatment", async () => {
    const input = { ...invoiceInput, tax_rate: 0 };
    await expect(createIssuedInvoice(input, "conversation", null, request())).rejects.toThrow("traitement");
    expect(tables.invoices).toHaveLength(0);
    await createIssuedInvoice({ ...input, vat_treatment: "out_of_scope" }, "conversation", null, request());
    expect(tables.invoices[0]).toMatchObject({ vat_treatment: "out_of_scope", tax_amount: 0 });
  });
});
describe("invoice review and confirmation", () => {
  it("prepares calculated lines without creating an invoice", async () => {
    const action = await prepareWorkflow("invoice_draft", invoiceInput, "conversation", null);
    expect(action.payload).toMatchObject({ total: 7200, subtotal: 6000, tax_amount: 1200 });
    expect(action.status).toBe("pending"); expect(tables.invoices).toHaveLength(0);
    expect(action).not.toHaveProperty("owner_id");
  });
  it("revises the preview, invalidates the earlier approval, then saves once", async () => {
    const original = await prepareWorkflow("invoice_draft", invoiceInput, "conversation", null);
    const revised = await actOnWorkflow(original.id, "revise", { due_date: "2027-12-15" }, request());
    expect(revised.payload).toMatchObject({ due_date: "2027-12-15", total: 7200 });
    await expect(actOnWorkflow(original.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request())).rejects.toThrow("remplacé");
    const completed = await actOnWorkflow(revised.id, "confirm", { total: 1, recipient: "attacker@example.com" }, request());
    expect(completed.status).toBe("completed"); expect(tables.invoices).toHaveLength(1);
    expect(tables.invoices[0]).toMatchObject({ id: revised.id, total: 7200, status: "draft", client_id: "client", dossier_id: null });
    const again = await actOnWorkflow(revised.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request());
    expect(again.result).toEqual(completed.result); expect(tables.invoices).toHaveLength(1);
  });
  it("allows only one concurrent confirmation to create a draft", async () => {
    const action = await prepareWorkflow("invoice_draft", invoiceInput, "conversation", null);
    const outcomes = await Promise.allSettled([actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request()), actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request())]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(tables.invoices).toHaveLength(1);
  });
  it("uses the deterministic invoice ID after a failed execution receipt", async () => {
    const action = await prepareWorkflow("invoice_draft", invoiceInput, "conversation", null);
    receiptFails = true;
    const result = await actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request());
    expect(result.status).toBe("completed"); expect(result.result?.invoice_id).toBe(action.id);
    expect(tables.chat_workflow_actions[0].status).toBe("processing");
    await expect(actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request())).rejects.toThrow("en cours");
    expect(tables.invoices).toHaveLength(1);
  });
});
describe("action authorization and scope", () => {
  it("rejects unauthenticated preparation", async () => {
    actor = null;
    await expect(prepareWorkflow("invoice_draft", invoiceInput, "conversation", null)).rejects.toMatchObject({ status: 401 });
  });
  it("rejects another actor’s action and conversation", async () => {
    const action = await prepareWorkflow("invoice_draft", invoiceInput, "conversation", null);
    actor = "intruder";
    await expect(actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request())).rejects.toMatchObject({ status: 404 });
    await expect(prepareWorkflow("invoice_draft", invoiceInput, "conversation", null)).rejects.toMatchObject({ status: 404 });
  });
  it("rechecks revoked permissions at execution and hides action history", async () => {
    const action = await prepareWorkflow("invoice_draft", invoiceInput, "conversation", null);
    mocks.can.mockResolvedValue(false);
    await expect(actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request())).rejects.toMatchObject({ status: 403 });
    expect(await listWorkflowActions("conversation", null)).toEqual([]);
    expect(tables.invoices).toHaveLength(0);
  });
  it("does not admit portal access to another dossier or business scope", async () => {
    tables.user_memberships = [{ user_id: "actor", status: "active", role_name: "client_portal", dossier_id: "dossier" }];
    await expect(prepareWorkflow("invoice_draft", invoiceInput, "conversation", null)).rejects.toMatchObject({ status: 403 });
    await expect(prepareWorkflow("invoice_draft", invoiceInput, "conversation", "other")).rejects.toMatchObject({ status: 403 });
    expect(tables.chat_workflow_actions).toHaveLength(0);
  });
  it("rejects clients from another scope and ambiguous client names", async () => {
    tables.clients[0].dossier_id = "dossier";
    await expect(prepareWorkflow("invoice_draft", invoiceInput, "conversation", null)).rejects.toThrow("Client introuvable");
    tables.clients[0].dossier_id = null;
    tables.clients.push({ ...tables.clients[0], id: "duplicate" });
    await expect(prepareWorkflow("invoice_draft", invoiceInput, "conversation", null)).rejects.toThrow("Plusieurs clients");
  });
  it("fails closed on membership errors and expired previews", async () => {
    queryError = "user_memberships";
    await expect(prepareWorkflow("invoice_draft", invoiceInput, "conversation", null)).rejects.toMatchObject({ status: 503 });
    queryError = null;
    const action = await prepareWorkflow("invoice_draft", invoiceInput, "conversation", null);
    tables.chat_workflow_actions[0].expires_at = "2000-01-01";
    await expect(actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request())).rejects.toThrow("expiré");
  });
});
describe("reviewed customer email execution", () => {
  it("prepares and reloads the email card even without a connected or configured sender", async () => {
    mocks.choices.mockResolvedValue([]);
    const action = await prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null);
    expect(action.status).toBe("pending"); expect(action.payload).toMatchObject({ message: expect.any(String), senders: [] });
    expect((await listWorkflowActions("conversation", null))[0].id).toBe(action.id);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("preserves previews when sender discovery is temporarily unavailable", async () => {
    mocks.choices.mockRejectedValue(new Error("Mailbox metadata unavailable"));
    const action = await prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null);
    expect(action.payload).toMatchObject({ senders: [{ id: "mohasib", available: true }], senders_unavailable: true });
    expect((await listWorkflowActions("conversation", null))[0].id).toBe(action.id);
    expect((await actOnWorkflow(action.id, "status", {}, request())).id).toBe(action.id);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("prepares an overdue reminder without sending, and confirms only once", async () => {
    const action = await prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null);
    expect(action.payload).toMatchObject({ total: 500, recipient: "atlas@example.com" });
    expect(mocks.send).not.toHaveBeenCalled();
    const sent = await actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request());
    expect(sent.result).toMatchObject({ email_id: "email-123", recipient: "atlas@example.com" });
    await actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request());
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send.mock.calls[0][0].actionId).toBe(action.id);
    expect(tables.chat_workflow_actions[0].payload.sender.id).toBe("mohasib");
  });
  it.each([300, 0])("sends the saved reminder unchanged when recorded balances later become %s", async (remaining) => {
    const action = await prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null);
    if (action.payload.kind === "invoice_draft" || action.payload.kind === "record_payment" || action.payload.kind === "invoice_correction") throw new Error("Email expected");
    const originalMessage = action.payload.message;
    mocks.receivables.mockResolvedValue(currentReceivables(remaining));
    const result = await actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request());
    expect(result.id).toBe(action.id); expect(result.status).toBe("completed");
    expect(mocks.send.mock.calls[0][0].message).toBe(originalMessage);
    expect(result.payload).toMatchObject({ total: 500, message: originalMessage });
    expect(mocks.receivables).toHaveBeenCalledTimes(1);
  });
  it("keeps an old reminder editable and sendable without reloading payment evidence", async () => {
    const action = await prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null);
    tables.chat_workflow_actions[0].expires_at = "2000-01-01";
    mocks.receivables.mockRejectedValue(new Error("Payment database unavailable"));
    const status = await actOnWorkflow(action.id, "status", {}, request());
    expect(status.expires_at).toBeNull(); expect(status.status).toBe("pending");
    const edited = await actOnWorkflow(action.id, "revise", { subject: "Relance préparée", message: "Mon message enregistré." }, request());
    tables.chat_workflow_actions.find((row) => row.id === edited.id)!.expires_at = "2000-01-01";
    const result = await actOnWorkflow(edited.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request());
    expect(result.status).toBe("completed"); expect(result.expires_at).toBeNull();
    expect(mocks.send.mock.calls[0][0]).toMatchObject({ subject: "Relance préparée", message: "Mon message enregistré." });
    expect(mocks.receivables).toHaveBeenCalledTimes(1);
  });
  it("persists reviewed recipient and message edits without trusting confirm input", async () => {
    const action = await prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null);
    const revised = await actOnWorkflow(action.id, "revise", { recipient: "finance@example.com", subject: "Rappel", message: "Bonjour, merci de votre retour." }, request());
    await actOnWorkflow(revised.id, "confirm", { recipient: "attacker@example.com", sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request());
    expect(mocks.send.mock.calls[0][0]).toMatchObject({ recipient: "finance@example.com", subject: "Rappel", message: "Bonjour, merci de votre retour." });
  });
  it("rejects a missing sender choice before claiming the action", async () => {
    const action = await prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null);
    await expect(actOnWorkflow(action.id, "confirm", {}, request())).rejects.toMatchObject({ status: 409 });
    expect(tables.chat_workflow_actions[0].status).toBe("pending"); expect(mocks.send).not.toHaveBeenCalled();
  });
  it("does not claim success when the provider rejects the email", async () => {
    const action = await prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null);
    mocks.send.mockRejectedValue(new EmailDeliveryError("Rejected", 502));
    await expect(actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request())).rejects.toMatchObject({ status: 502 });
    expect(tables.chat_workflow_actions[0]).toMatchObject({ status: "pending", result: null });
  });
  it("keeps uncertain network delivery locked instead of permitting a blind resend", async () => {
    const action = await prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null);
    mocks.send.mockRejectedValue(new Error("Network disconnected"));
    await expect(actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request())).rejects.toThrow("Ne renvoyez pas");
    expect(tables.chat_workflow_actions[0].status).toBe("processing");
    await expect(actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request())).rejects.toMatchObject({ status: 409 });
    expect(mocks.send).toHaveBeenCalledOnce();
    await expect(prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null)).rejects.toThrow("reste à vérifier");
  });
  it("blocks sending without configuration or a valid recipient", async () => {
    const action = await prepareWorkflow("payment_reminder", { client_name: "Atlas" }, "conversation", null);
    vi.stubEnv("RESEND_API_KEY", "");
    await expect(actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request())).rejects.toMatchObject({ status: 503 });
    await expect(actOnWorkflow(action.id, "revise", { recipient: "broken" }, request())).rejects.toThrow("destinataire");
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("requires invoice issuance, then attaches the actual authenticated PDF", async () => {
    tables.invoices = [{ id: "invoice", user_id: "owner", dossier_id: null, invoice_type: "facture", invoice_number: "FAC-1", status: "draft", total: 1200, client_id: "client", clients: tables.clients[0] }];
    await expect(prepareWorkflow("invoice_email", { invoice_id: "invoice" }, "conversation", null)).rejects.toMatchObject({ status: 409 });
    tables.invoices[0].status = "sent";
    const action = await prepareWorkflow("invoice_email", { invoice_id: "invoice" }, "conversation", null);
    await actOnWorkflow(action.id, "confirm", { sender: "mohasib", sender_email: "noreply@mohasibai.com" }, request());
    expect(mocks.pdf).toHaveBeenCalledOnce();
    expect(mocks.send.mock.calls[0][0].attachments[0].content.toString()).toBe("PDF");
  });
});
