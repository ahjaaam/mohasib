import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  manzaScope:vi.fn(),manzaCreate:vi.fn(),manzaAct:vi.fn(),youCanScope:vi.fn(),readYouCan:vi.fn(),createClient: vi.fn(), createAdminClient: vi.fn(), can: vi.fn(), stream: vi.fn(), generateTitle: vi.fn(), receivables: vi.fn(), prepareCorrection: vi.fn(), findClients: vi.fn(), createClientRecord: vi.fn(), updateClientRecord: vi.fn(), loadContext: vi.fn(), rememberContext: vi.fn(), reuseInvoiceDetails: vi.fn(), createIssuedInvoice: vi.fn(), resumeInvoiceCreation: vi.fn(), prepareWorkflow: vi.fn(),
}));
vi.mock("@/lib/chat-business-tools", async () => import("../../../lib/chat-business-tools"));
vi.mock("@/lib/chat-business.server", async () => import("../../../lib/chat-business.server"));
vi.mock("@/lib/manza.server", () => ({ manzaScope:mocks.manzaScope,createManzaInvoiceLink:mocks.manzaCreate,actOnManzaInvoice:mocks.manzaAct }));
vi.mock("@/lib/youcan.server", () => ({ youCanScope:mocks.youCanScope,readYouCan:mocks.readYouCan }));
vi.mock("@/lib/ai-chat-telemetry.server", async () => import("../../../lib/ai-chat-telemetry.server"));
vi.mock("@/lib/chat-progress", async () => import("../../../lib/chat-progress"));
vi.mock("server-only", () => ({}));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { stream: mocks.stream, create: mocks.generateTitle }; } }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true }), getClientIp: () => "127.0.0.1", tooManyRequests: vi.fn() }));
vi.mock("@/lib/account-owner", () => ({ resolveAccountOwnerId: async () => "owner" }));
vi.mock("@/lib/team", () => ({ getUserAccessProfile: async () => ({ roleName: "collaborateur" }) }));
vi.mock("@/lib/rbac", () => ({ can: mocks.can }));
vi.mock("@/lib/audit", () => ({ createVersion: vi.fn(), logAudit: vi.fn() }));
vi.mock("@/lib/request-meta", () => ({ getRequestMeta: () => ({}) }));
vi.mock("@/lib/document-numbers", () => ({ getInvoiceNumberPrefix: vi.fn(), getNextInvoiceDocumentNumber: vi.fn() }));
vi.mock("@/lib/invoice-search.server", async () => import("../../../lib/invoice-search.server"));
vi.mock("@/lib/financial-period.server", async () => import("../../../lib/financial-period.server"));
vi.mock("@/lib/chat-clients.server", () => ({ findChatClients: mocks.findClients, createChatClient: mocks.createClientRecord, updateChatClient: mocks.updateClientRecord }));
vi.mock("@/lib/conversation-context", async () => import("../../../lib/conversation-context"));
vi.mock("@/lib/conversation-context.server", () => ({ loadConversationContext: mocks.loadContext, rememberConversationContext: mocks.rememberContext }));
vi.mock("@/lib/invoice-retry", async () => import("../../../lib/invoice-retry"));
vi.mock("@/lib/financial-summary", async () => import("../../../lib/financial-summary"));
vi.mock("@/lib/chat-agent", async () => import("../../../lib/chat-agent"));
vi.mock("@/lib/customer-receivables", async () => import("../../../lib/customer-receivables"));
vi.mock("@/lib/chat-workflows.server", () => ({ prepareInvoiceCorrection: mocks.prepareCorrection, WorkflowError: class extends Error { constructor(message: string, public status = 400, public code?: string) { super(message); } }, reuseInvoiceDetails: mocks.reuseInvoiceDetails, resumeInvoiceCreation: mocks.resumeInvoiceCreation, createIssuedInvoice: mocks.createIssuedInvoice, prepareWorkflow: mocks.prepareWorkflow, listWorkflowActions: async () => [] }));
vi.mock("@/lib/customer-receivables.server", () => ({ getCustomerReceivables: mocks.receivables }));
vi.mock("@/lib/assistant-attachments", () => ({ ASSISTANT_ATTACHMENT_MAX_FILES: 3, ASSISTANT_ATTACHMENT_MAX_TEXT: 24000, ASSISTANT_ATTACHMENT_MAX_TOTAL_BYTES: 20_971_520, extractAssistantAttachment: vi.fn() }));
vi.mock("@/lib/chat-mentions", () => ({ parseMentionReferences: () => [] }));

import { POST } from "./route";
import { WorkflowError } from "@/lib/chat-workflows.server";

let requestedTool: string;
let toolInput: Record<string, unknown>;
let reads: string[];
let financialError: boolean;
let failingTable: string | null;
let lastStream: string;
let writes: Array<{ table: string; values: any }>;
let historySaveError: boolean;
let historyRefreshError: boolean;
let onAssistantSaved: ((values: any) => void) | null;
let financialRows: Record<string, Array<Record<string, any>>>;
let failRangeFrom: string | null;
let invocations: Array<{ system?: string; messages: Array<{ content: unknown }> }>;

function query(table: string) {
  if (["invoices", "transactions", "invoice_payments"].includes(table)) reads.push(table);
  const valueAt = (row: Record<string, any>, key: string) => key.split(".").reduce((value, part) => value?.[part], row);
  const filters: Array<(row: Record<string, any>) => boolean> = [];
  let offset = 0, end = Infinity;
  let fromDate: string | null = null;
  let mode = "select";
  let inserted: any;
  const ordering: Array<{ key: string; ascending: boolean }> = [];
  const result = () => ({ data: (financialRows[table] ?? []).filter(row => filters.every(filter => filter(row))).sort((a, b) => {
    for (const { key, ascending } of ordering) {
      const difference = String(a[key]).localeCompare(String(b[key]));
      if (difference) return ascending ? difference : -difference;
    }
    return 0;
  }).slice(offset, end + 1), error: (historySaveError && table === "chat_messages" && inserted?.role === "assistant") || (historyRefreshError && table === "chat_conversations" && mode === "update") || failingTable === table || (financialError && table === "transactions") || (failRangeFrom !== null && fromDate === failRangeFrom) ? { message: "Database down" } : null });
  const builder = {
    select: () => builder,
    eq: (key: string, value: unknown) => { filters.push(row => valueAt(row, key) === value); return builder; },
    is: (key: string, value: unknown) => { filters.push(row => (valueAt(row, key) ?? null) === value); return builder; },
    in: (key: string, values: unknown[]) => { filters.push(row => values.includes(valueAt(row, key))); return builder; },
    gte: (key: string, value: string) => { fromDate = value; filters.push(row => valueAt(row, key) >= value); return builder; },
    lte: (key: string, value: string) => { filters.push(row => valueAt(row, key) <= value); return builder; },
    ilike: (key: string, value: string) => { filters.push(row => String(row[key]).toLowerCase() === value.toLowerCase()); return builder; },
    order: (key: string, options?: { ascending?: boolean }) => { ordering.push({ key, ascending: options?.ascending !== false }); return builder; }, limit: () => builder,
    range: (from: number, to: number) => { offset = from; end = to; return builder; }, insert: (values: any) => { mode = "insert"; inserted = values; writes.push({ table, values }); if (table === "chat_messages" && values.role === "assistant") onAssistantSaved?.(values); return builder; }, update: (values: any) => { mode = "update"; if (table === "ai_chat_calls" || table === "chat_conversations") writes.push({ table, values }); return builder; },
    single: async () => ({ data: { id: "conversation" }, error: null }),
    maybeSingle: async () => ({ data: { id: table === "companies" ? "company" : "conversation" }, error: null }),
    then: <T>(resolve: (value: ReturnType<typeof result>) => T) => Promise.resolve(result()).then(resolve),
  };
  return builder;
}

async function runTool(dossierId?: string, content = "Qui me doit de l’argent ?") {
  const response = await POST(new NextRequest("https://app.mohasibai.com/api/chat", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dossier_id: dossierId, conversation_id: "conversation", messages: [{ role: "user", content }] }),
  }));
  expect(response.status).toBe(200);
  lastStream = await response.text();
  expect(lastStream).toContain("[DONE]");
  const results = invocations[1].messages.at(-1)?.content as Array<{ content: string }>;
  return JSON.parse(results[0].content);
}

describe("business assistant financial tool execution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requestedTool = "get_customer_receivables"; toolInput = {}; reads = []; financialError = false; invocations = []; financialRows = {}; failRangeFrom = null; failingTable = null; writes = []; historySaveError = false; historyRefreshError = false; onAssistantSaved = null;
    mocks.can.mockResolvedValue(true);
    mocks.loadContext.mockResolvedValue({ state: {}, persisted: true });
    mocks.rememberContext.mockResolvedValue(true);
    mocks.receivables.mockResolvedValue({ status: "empty", outstanding: 0, overdue: 0, outstanding_count: 0, invoices: [], as_of: "2026-10-30" });
    mocks.createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "actor", email: "actor@example.com" } } }) }, from: query });
    mocks.createAdminClient.mockReturnValue({ from: query, rpc: async () => ({ data: { allowed: true }, error: null }) });
    mocks.stream.mockImplementation((request) => {
      const isToolTurn = invocations.length === 0;
      invocations.push(request);
      return {
        async *[Symbol.asyncIterator]() {
          if (!isToolTurn) yield { type: "content_block_delta", delta: { type: "text_delta", text: "Voici le résultat." } };
        },
        finalMessage: async () => isToolTurn
          ? { stop_reason: "tool_use", content: [{ type: "tool_use", id: "tool-call", name: requestedTool, input: toolInput }] }
          : { stop_reason: "end_turn", content: [{ type: "text", text: "Voici le résultat." }] },
      };
    });
  });

  async function rawStream() {
    const response = await POST(new NextRequest("https://app.mohasibai.com/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversation_id: "conversation", messages: [{ role: "user", content: "Crée le client puis sa facture." }] }) }));
    const text = await response.text();
    const frames = text.split("\n\n").filter(frame => frame.startsWith("data: ") && frame !== "data: [DONE]").map(frame => JSON.parse(frame.slice(6)));
    return { text, frames };
  }
  it("saves a generated title for a new conversation while streaming the answer", async () => {
    const prompt = "Bonjour, pourrais-tu m’indiquer quelles factures clients sont en retard de paiement ?";
    mocks.generateTitle.mockResolvedValue({ content: [{ type: "text", text: "« Factures clients en retard. »" }] });
    const response = await POST(new NextRequest("https://app.mohasibai.com/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: prompt }] }),
    }));
    expect(response.status).toBe(200);
    const stream = await response.text();
    expect(stream).toContain("Voici le résultat.");
    expect(stream).toContain("[DONE]");
    expect(mocks.generateTitle).toHaveBeenCalledOnce();
    expect(writes).toContainEqual({ table: "chat_conversations", values: { title: "Factures clients en retard" } });
  });
  it("routes archive search and period exports through the authenticated chat scope", async () => {
    requestedTool="search_archive"; toolInput={kind:"document",category:"Contrat"};
    financialRows.company_documents=[{id:"doc",user_id:"owner",dossier_id:null,name:"Bail",document_category:"Contrat",created_at:"2026-09-01"},{id:"foreign",user_id:"other",dossier_id:null}];
    expect(await runTool()).toMatchObject({documents:[{id:"doc",lien_fichier:"/api/archive/documents/doc/content"}]});
    requestedTool="prepare_business_export";toolInput={kind:"transactions",date_from:"2026-09-01",date_to:"2026-09-30"};invocations=[];
    expect(await runTool()).toMatchObject({statut:"export_ready",format:"xlsx",nombre_lignes:0});
    expect(lastStream).toContain("Export disponible au téléchargement");
  });
  it("creates Manza links only for the verified invoice in the active scope",async()=>{
    requestedTool="create_manza_payment_link";toolInput={invoice_id:"invoice"};mocks.manzaScope.mockResolvedValue({actorId:"actor",ownerId:"owner",companyId:"company",dossierId:null});
    mocks.manzaCreate.mockResolvedValue({url:"https://ma.manza.dev/payment-link/test",state:"active",mode:"sandbox",amount:100});
    expect(await runTool()).toMatchObject({link:{state:"active",mode:"sandbox"}});expect(mocks.manzaCreate).toHaveBeenCalledWith(expect.objectContaining({actorId:"actor"}),"invoice");
    mocks.manzaScope.mockResolvedValue({actorId:"other",ownerId:"owner",companyId:"company"});mocks.manzaCreate.mockClear();invocations=[];expect(await runTool()).toMatchObject({statut:"forbidden"});expect(mocks.manzaCreate).not.toHaveBeenCalled();
  });
  it("reads YouCan with the authenticated business scope and provider-specific definitions", async () => {
    requestedTool="get_youcan_sales";toolInput={period:"custom",date_from:"2026-10-01",date_to:"2026-10-31"};
    mocks.youCanScope.mockResolvedValue({actorId:"actor",ownerId:"owner",companyId:"company",dossierId:null,key:"company:business"});
    mocks.readYouCan.mockResolvedValue({statut:"ok",history_complete:false,definition:"Statuts YouCan, pas des encaissements bancaires",totals:[{currency:"MAD",ordered_total:1200}]});
    const result=await runTool();expect(result).toMatchObject({history_complete:false,totals:[{ordered_total:1200}]});expect(mocks.readYouCan).toHaveBeenCalledWith(expect.objectContaining({companyId:"company"}),toolInput,true);
    mocks.youCanScope.mockResolvedValue({actorId:"another",ownerId:"owner",companyId:"company"});mocks.readYouCan.mockClear();
    invocations=[];expect(await runTool()).toMatchObject({statut:"forbidden"});expect(mocks.readYouCan).not.toHaveBeenCalled();
  });
  it("records every provider call of a multi-step request and its actual token cost", async () => {
    mocks.stream.mockImplementation(request => {
      const turn = invocations.length; invocations.push(request);
      return { async *[Symbol.asyncIterator]() {}, finalMessage: async () => ({ id: `msg-${turn}`, model: "claude-sonnet-4-6", usage: { input_tokens: 1000, output_tokens: 100 }, stop_reason: turn ? "end_turn" : "tool_use", content: turn ? [] : [{ type: "tool_use", id: "lookup", name: "get_customer_receivables", input: {} }] }) };
    });
    await rawStream();
    const starts = writes.filter(w => w.table === "ai_chat_calls" && w.values.status === "running");
    const finishes = writes.filter(w => w.table === "ai_chat_calls" && w.values.status === "completed");
    expect(starts).toHaveLength(2); expect(finishes).toHaveLength(2);
    expect(starts[0].values.request_id).toBe(starts[1].values.request_id);
    expect(starts[0].values).toMatchObject({ company_id: "company", actor_id: "actor", conversation_id: "conversation" });
    expect(finishes.map(w => w.values.estimated_cost_usd)).toEqual([.0045, .0045]);
    expect(writes.some(w => w.table === "ai_chat_tool_events" && w.values.tool === "get_customer_receivables")).toBe(true);
  });
  it("streams a real tool start and completion in order without changing its result", async () => {
    const { frames } = await rawStream();
    const progress = frames.filter(frame => frame.progress?.tool === "get_customer_receivables").map(frame => frame.progress);
    expect(progress.map(p => p.state)).toEqual(["running", "completed"]);
    expect(progress[0].label).toBe("Calcul des soldes clients…");
    expect(frames.some(frame => frame.notice)).toBe(false);
  });
  it("keeps a completed client and partial text when the model fails before the invoice step", async () => {
    mocks.createClientRecord.mockResolvedValue({ statut: "client_created", client: { id: "client", name: "Nova", lien: "/clients/client" } });
    mocks.stream.mockImplementation(request => {
      const turn = invocations.length; invocations.push(request);
      return { async *[Symbol.asyncIterator]() { if (turn === 1) { yield { type: "content_block_delta", delta: { type: "text_delta", text: "Le client est enregistré." } }; throw new Error("Provider disconnected"); } }, finalMessage: async () => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "client", name: "create_client", input: { name: "Nova" } }] }) };
    });
    const { text, frames } = await rawStream();
    const notice = frames.find(frame => frame.notice)?.notice;
    expect(notice).toMatchObject({ code: "model_error", results: ["Client Nova enregistré."] });
    expect(text).toContain("Le client est enregistré."); expect(text).toContain("[DONE]");
    const saved = writes.find(write => write.table === "chat_messages" && write.values.role === "assistant")!.values.content;
    expect(saved).toContain("Le client est enregistré."); expect(saved).toContain("Client Nova enregistré.");
    expect(mocks.createClientRecord).toHaveBeenCalledTimes(1); expect(mocks.createIssuedInvoice).not.toHaveBeenCalled();
  });
  it("explains output truncation and persists the partial answer", async () => {
    mocks.stream.mockImplementation(request => { invocations.push(request); return { async *[Symbol.asyncIterator]() { yield { type: "content_block_delta", delta: { type: "text_delta", text: "Voici le début de la réponse" } }; }, finalMessage: async () => ({ stop_reason: "max_tokens", content: [] }) }; });
    const { frames } = await rawStream();
    expect(frames.find(frame => frame.notice)?.notice.code).toBe("output_limit");
    expect(writes.find(write => write.values.role === "assistant")?.values.content).toContain("Voici le début de la réponse");
  });
  it("explains the tool-step limit without executing another round", async () => {
    mocks.stream.mockImplementation(request => { invocations.push(request); return { async *[Symbol.asyncIterator]() {}, finalMessage: async () => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: `read-${invocations.length}`, name: "get_customer_receivables", input: {} }] }) }; });
    const { frames } = await rawStream();
    expect(invocations).toHaveLength(6);
    expect(frames.find(frame => frame.notice)?.notice.code).toBe("step_limit");
    expect(mocks.createIssuedInvoice).not.toHaveBeenCalled();
  });
  it("keeps draft preparations distinct from financial execution after a model error", async () => {
    mocks.prepareWorkflow.mockResolvedValue({ id: "payment", kind: "record_payment", status: "pending", payload: { kind: "record_payment" } });
    mocks.stream.mockImplementation(request => { const turn = invocations.length; invocations.push(request); return { async *[Symbol.asyncIterator]() { if (turn) throw new Error("Disconnected"); }, finalMessage: async () => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "p", name: "prepare_invoice_payment", input: { amount: 800 } }] }) }; });
    const { frames } = await rawStream();
    expect(frames.find(frame => frame.action)?.action.id).toBe("payment");
    expect(frames.find(frame => frame.notice)?.notice.results.join(" ")).toContain("Aucun paiement enregistré");
  });
  it("reports unresolved tool errors and history-write failures accurately", async () => {
    requestedTool = "get_financial_summary"; financialError = true; historySaveError = true;
    const { frames } = await rawStream();
    expect(frames.filter(frame => frame.notice).map(frame => frame.notice.code)).toEqual(["tool_failure", "history_save_failed"]);
  });
  it("does not call a saved answer unsaved when only the conversation list refresh fails", async () => {
    historyRefreshError = true;
    const { frames } = await rawStream();
    expect(frames.find(frame => frame.notice)?.notice.code).toBe("history_refresh_failed");
  });

  it("persists a completed operation after the browser disconnects, without replaying the write", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const saved = new Promise<any>(resolve => { onAssistantSaved = resolve; });
    mocks.createClientRecord.mockResolvedValue({ statut: "client_created", client: { id: "client", name: "Nova" } });
    mocks.stream.mockImplementation(request => {
      const turn = invocations.length; invocations.push(request);
      return { async *[Symbol.asyncIterator]() { if (turn) { await gate; yield { type: "content_block_delta", delta: { type: "text_delta", text: "Client Nova enregistré." } }; } }, finalMessage: async () => turn ? { stop_reason: "end_turn", content: [] } : { stop_reason: "tool_use", content: [{ type: "tool_use", id: "client", name: "create_client", input: { name: "Nova" } }] } };
    });
    const response = await POST(new NextRequest("https://app.mohasibai.com/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversation_id: "conversation", messages: [{ role: "user", content: "Crée le client Nova." }] }) }));
    const reader = response.body!.getReader(); const decoder = new TextDecoder(); let received = "";
    while (!received.includes('"label":"Client enregistré"')) { const value = await reader.read(); if (value.done) break; received += decoder.decode(value.value); }
    await reader.cancel(); release();
    expect((await saved).content).toBe("Client Nova enregistré.");
    expect(mocks.createClientRecord).toHaveBeenCalledTimes(1);
  });

  it("executes direct invoice creation and streams the final PDF result", async () => {
    requestedTool = "create_invoice";
    toolInput = { client_name: "Atlas", amount: 6000 };
    mocks.createIssuedInvoice.mockResolvedValue({ id: "issued-action", kind: "invoice_draft", status: "completed", result: { issued: true, pdf_url: "/api/invoices/issued-action/pdf" } });
    const result = await runTool();
    expect(result.statut).toBe("invoice_issued");
    expect(mocks.createIssuedInvoice).toHaveBeenCalledWith(toolInput, "conversation", null, expect.any(NextRequest), { newInvoice: false, requestKey: expect.any(String) });
    expect(mocks.prepareWorkflow).not.toHaveBeenCalled();
    expect(lastStream).toContain("/api/invoices/issued-action/pdf");
  });

  it("supplies durable structured context even when its source messages are absent", async () => {
    mocks.loadContext.mockResolvedValue({ state: { active_client: { id: "atlas", name: "Atlas" }, invoice_template: { source_action_id: "old-action", items: [{ description: "Conseil", quantity: 3, unit_price: 2000 }], tax_rate: 20 } }, persisted: true });
    await runTool();
    expect(invocations[0].system).toContain('"source_action_id":"old-action"');
    expect(invocations[0].system).toContain('"unit_price":2000');
  });
  it("resolves same-service invoice inputs on the server before creation", async () => {
    requestedTool = "create_invoice";
    toolInput = { client_name: "Boost Market", reuse_action_id: "old-action", quantity: 2 };
    const resolved = { client_name: "Boost Market", items: [{ description: "Conseil", quantity: 2, unit_price: 2000 }], tax_rate: 20 };
    mocks.reuseInvoiceDetails.mockResolvedValue(resolved);
    mocks.createIssuedInvoice.mockResolvedValue({ id: "new", status: "completed", result: { issued: true } });
    await runTool(undefined, "Même prestation pour Boost Market, mais deux jours.");
    expect(mocks.reuseInvoiceDetails).toHaveBeenCalledWith(toolInput, "conversation", null);
    expect(mocks.createIssuedInvoice).toHaveBeenCalledWith(resolved, "conversation", null, expect.any(NextRequest), expect.any(Object));
  });

  it("remembers an unfinished invoice when its client is missing", async () => {
    requestedTool = "create_invoice";
    toolInput = { client_name: "Nouveau commerce", items: [{ description: "Conseil", quantity: 3, unit_price: 2000 }], tax_rate: 20 };
    mocks.createIssuedInvoice.mockRejectedValue(new WorkflowError("Client introuvable", 404, "client_not_found"));
    const result = await runTool();
    expect(result.statut).toBe("client_details_required");
    expect(result.pending_invoice).toMatchObject({ mode: "create", input: toolInput });
    expect(mocks.rememberContext).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ pending_invoice: result.pending_invoice }));
  });
  it("creates the requested client then continues the invoice in the same conversation", async () => {
    mocks.createClientRecord.mockResolvedValue({ statut: "client_created", client: { id: "new-client", name: "Boost Market", lien: "/clients/new-client" } });
    mocks.createIssuedInvoice.mockResolvedValue({ id: "invoice", status: "completed", result: { issued: true } });
    mocks.stream.mockImplementation((request) => {
      const turn = invocations.length;
      invocations.push(request);
      const tool = turn === 0 ? { name: "create_client", input: { name: "Boost Market", email: "contact@boost.ma" } } : { name: "create_invoice", input: { client_name: "Boost Market", amount: 6000, tax_rate: 20 } };
      return {
        async *[Symbol.asyncIterator]() { if (turn === 2) yield { type: "content_block_delta", delta: { type: "text_delta", text: "Client et facture créés." } }; },
        finalMessage: async () => turn < 2 ? { stop_reason: "tool_use", content: [{ type: "tool_use", id: `client-tool-${turn}`, ...tool }] } : { stop_reason: "end_turn", content: [{ type: "text", text: "Client et facture créés." }] },
      };
    });
    await runTool(undefined, "Crée Boost Market, contact@boost.ma, puis sa facture de 6 000 DH HT.");
    expect(mocks.createClientRecord).toHaveBeenCalledWith({ name: "Boost Market", email: "contact@boost.ma" }, expect.objectContaining({ conversationId: "conversation", ownerId: "owner", dossierId: null }), expect.any(NextRequest));
    expect(mocks.createIssuedInvoice).toHaveBeenCalled();
    expect(invocations[1].system).toContain('"active_client":{"id":"new-client","name":"Boost Market"}');
  });
  it("uses the scoped update tool for only the requested contact changes", async () => {
    requestedTool = "update_client";
    toolInput = { client_id: "atlas", changes: { email: "new@atlas.ma" } };
    mocks.updateClientRecord.mockResolvedValue({ statut: "client_updated", client: { id: "atlas", name: "Atlas" }, changed_fields: ["email"] });
    expect(await runTool(undefined, "Change l’email d’Atlas pour new@atlas.ma.")).toMatchObject({ statut: "client_updated" });
    expect(mocks.updateClientRecord).toHaveBeenCalledWith(toolInput, expect.objectContaining({ actorId: "actor", ownerId: "owner" }), expect.any(NextRequest));
  });

  it("prepares an issued-invoice correction card without confirming it", async () => {
    requestedTool = "prepare_invoice_correction";
    toolInput = { invoice_id: "old-invoice", quantity: 2 };
    mocks.prepareCorrection.mockResolvedValue({ statut: "awaiting_user_review", action: { id: "correction", kind: "invoice_correction", status: "pending" } });
    const result = await runTool(undefined, "C’était deux jours au lieu de trois sur cette facture.");
    expect(result.statut).toBe("awaiting_user_review");
    expect(mocks.prepareCorrection).toHaveBeenCalledWith(toolInput, "conversation", null);
    expect(lastStream).toContain('"id":"correction"');
    expect(mocks.createIssuedInvoice).not.toHaveBeenCalled();
  });

  it("routes a bare retry to the persisted invoice even if the model calls create_invoice again", async () => {
    requestedTool = "create_invoice";
    toolInput = { client_name: "Atlas", amount: 9999 };
    mocks.resumeInvoiceCreation.mockResolvedValue({ id: "original", kind: "invoice_draft", status: "completed", result: { issued: true, pdf_url: "/api/invoices/original/pdf" } });
    const result = await runTool(undefined, "La connexion a coupé, reprends.");
    expect(result.statut).toBe("invoice_issued");
    expect(mocks.resumeInvoiceCreation).toHaveBeenCalledWith(undefined, "conversation", null, expect.any(NextRequest));
    expect(mocks.createIssuedInvoice).not.toHaveBeenCalled();
    expect(lastStream).toContain("/api/invoices/original/pdf");
  });
  it("only permits a new identical invoice when the user explicitly requests another", async () => {
    requestedTool = "create_invoice";
    toolInput = { client_name: "Atlas", amount: 6000, create_another: true };
    mocks.createIssuedInvoice.mockResolvedValue({ id: "new", kind: "invoice_draft", status: "completed", result: { issued: true } });
    await runTool(undefined, "Crée une autre facture identique pour Atlas.");
    expect(mocks.createIssuedInvoice).toHaveBeenCalledWith(toolInput, "conversation", null, expect.any(NextRequest), { newInvoice: true, requestKey: expect.any(String) });
  });
  it.each([
    ["create_invoice_draft", "invoice_draft"], ["prepare_payment_reminder", "payment_reminder"], ["prepare_invoice_email", "invoice_email"], ["prepare_invoice_payment", "record_payment"],
  ])("streams a review card for %s without executing the proposed action", async (tool, kind) => {
    requestedTool = tool;
    toolInput = { client_name: "Atlas", amount: 6000 };
    mocks.prepareWorkflow.mockResolvedValue({ id: "action", kind, status: "pending", payload: { kind, total: 7200 } });
    const result = await runTool();
    expect(result.statut).toBe("awaiting_user_review");
    expect(mocks.prepareWorkflow).toHaveBeenCalledWith(kind, toolInput, "conversation", null);
    expect(lastStream).toContain('"action":{"id":"action"');
    expect(reads).toEqual([]);
  });

  it.each([
    ["list_invoices", "invoice"], ["list_transactions", "accounting"], ["get_financial_summary", "accounting"], ["get_financial_records", "invoice"], ["get_financial_records", "accounting"], ["get_company_profile", "settings"],
  ])("denies %s before querying records when %s read access is absent", async (tool, resource) => {
    requestedTool = tool;
    mocks.can.mockImplementation(async (_context, permissionResource, action) => action !== "read" || permissionResource !== resource);
    expect(await runTool()).toMatchObject({ statut: "forbidden" });
    expect(reads).toEqual([]);
    expect(mocks.can).toHaveBeenCalledWith({ userId: "actor", companyId: "company", dossierId: null, scope: "business" }, resource, "read");
  });

  it("passes exact balances and linked-credit amounts to the model", async () => {
    mocks.receivables.mockResolvedValue({
      status: "ok", as_of: "2026-10-30", outstanding: 5000, overdue: 5000, outstanding_count: 1,
      invoices: [{ id: "invoice", invoice_number: "F-001", clients: { name: "Atlas" }, issue_date: "2026-09-01", due_date: "2026-10-01", total: 10000, received: 4000, credited: 1000, remaining: 5000, overdue: true }],
    });
    const result = await runTool();
    expect(result).toMatchObject({ outstanding: 5000, matching_count: 1, truncated: false });
    expect(result.invoices[0]).toMatchObject({ encaissements_confirmes: 4000, avoirs_lies: 1000, reste_a_encaisser: 5000, lien: "/factures/invoice" });
  });

  it("lets the model retrieve subsequent pages without changing full-scope totals", async () => {
    mocks.receivables.mockResolvedValue({ status: "ok", outstanding: 25, invoices: Array.from({ length: 25 }, (_, id) => ({ id: `invoice-${id}`, remaining: 1, overdue: true })) });
    toolInput = { offset: 20 };
    const result = await runTool();
    expect(result).toMatchObject({ outstanding: 25, matching_count: 25, displayed_count: 5, offset: 20, next_offset: null, truncated: true });
    expect(result.invoices[0].id).toBe("invoice-20");
  });

  it("preserves unavailable state instead of inventing zero receivables", async () => {
    mocks.receivables.mockResolvedValue({ status: "unavailable", message: "Règlements indisponibles" });
    const result = await runTool();
    expect(result.status).toBe("unavailable");
    expect(result).not.toHaveProperty("outstanding");
  });

  it("finds an old invoice and lets the model prepare its email using the verified ID in the same conversation", async () => {
    requestedTool = "list_invoices";
    toolInput = { client_name: "Adidas", date_from: "2026-09-01", date_to: "2026-09-30" };
    financialRows.clients = [{ id: "adidas", user_id: "owner", dossier_id: null, name: "ADIDAS LLC" }];
    financialRows.invoices = [{ id: "old-invoice", invoice_number: "FAC-2026-0042", client_id: "adidas", user_id: "owner", dossier_id: null, issue_date: "2026-09-15", status: "sent", invoice_type: "facture", total: 7200, currency: "MAD", clients: { name: "ADIDAS LLC" } }];
    mocks.prepareWorkflow.mockResolvedValue({ id: "email-action", kind: "invoice_email", status: "pending", payload: { kind: "invoice_email" } });
    mocks.stream.mockImplementation((request) => {
      const turn = invocations.length;
      invocations.push(request);
      const tool = turn === 0 ? { name: requestedTool, input: toolInput } : { name: "prepare_invoice_email", input: { invoice_id: "old-invoice" } };
      return {
        async *[Symbol.asyncIterator]() { if (turn === 2) yield { type: "content_block_delta", delta: { type: "text_delta", text: "L’email est prêt à vérifier." } }; },
        finalMessage: async () => turn < 2 ? { stop_reason: "tool_use", content: [{ type: "tool_use", id: `tool-${turn}`, ...tool }] } : { stop_reason: "end_turn", content: [{ type: "text", text: "L’email est prêt à vérifier." }] },
      };
    });
    const found = await runTool();
    expect(found.factures[0]).toMatchObject({ id: "old-invoice", lien: "/factures/old-invoice", lien_pdf: "/api/invoices/old-invoice/pdf?preview=1" });
    expect(mocks.prepareWorkflow).toHaveBeenCalledWith("invoice_email", { invoice_id: "old-invoice" }, "conversation", null);
    expect(lastStream).toContain('"id":"email-action"');
  });
  it("returns a search error to the model instead of breaking the stream on invalid filters", async () => {
    requestedTool = "list_invoices";
    toolInput = { date_from: "not-a-date" };
    expect(await runTool()).toMatchObject({ statut: "unavailable" });
    expect(reads).toEqual([]);
  });

  it("calculates September versus August with inclusive boundaries and scoped records", async () => {
    requestedTool = "get_financial_summary";
    toolInput = { period: "custom", date_from: "2026-09-01", date_to: "2026-09-30", comparison: { date_from: "2026-08-01", date_to: "2026-08-31" } };
    const movement = (date: string, amount: number, extra = {}) => ({ user_id: "owner", dossier_id: null, date, amount, type: "income", ...extra });
    financialRows.transactions = [movement("2026-09-01", 100), movement("2026-09-30", 200), movement("2026-10-01", 999), movement("2026-08-01", 100), movement("2026-08-31", 100), movement("2026-07-31", 999), movement("2026-09-15", 999, { user_id: "other" }), movement("2026-09-15", 999, { dossier_id: "other-dossier" })];
    const invoice = (issue_date: string, tax_amount: number, extra = {}) => ({ user_id: "owner", dossier_id: null, issue_date, tax_amount, status: "sent", invoice_type: "facture", currency: "MAD", ...extra });
    financialRows.invoices = [invoice("2026-09-01", 60), invoice("2026-09-30", 10, { invoice_type: "avoir_client" }), invoice("2026-09-15", 999, { status: "draft" }), invoice("2026-08-31", 40), invoice("2026-10-01", 999)];
    const result = await runTool();
    expect(result).toMatchObject({ du: "2026-09-01", au: "2026-09-30", entrees_enregistrees: 300, tva_sur_factures_de_la_periode: 50, nombre_mouvements: 2 });
    expect(result.comparaison.periode_reference).toMatchObject({ du: "2026-08-01", au: "2026-08-31", entrees_enregistrees: 200, tva_sur_factures_de_la_periode: 40 });
    expect(result.comparaison.ecarts.entrees_enregistrees).toMatchObject({ ecart_mad: 100, variation_pourcent: 50 });
    expect(result.comparaison).not.toHaveProperty("creances_clients");
    expect(mocks.receivables).toHaveBeenCalledTimes(1);
  });
  it("reads all pages of a custom period rather than just the first 500 movements", async () => {
    requestedTool = "get_financial_summary";
    toolInput = { period: "custom", date_from: "2026-09-01", date_to: "2026-09-30" };
    financialRows.transactions = Array.from({ length: 501 }, () => ({ user_id: "owner", dossier_id: null, date: "2026-09-15", type: "income", amount: "0.10" }));
    expect(await runTool()).toMatchObject({ entrees_enregistrees: 50.1, nombre_mouvements: 501 });
  });
  it("isolates both comparison periods to the authorized dossier", async () => {
    requestedTool = "get_financial_summary";
    toolInput = { period: "custom", date_from: "2026-09-01", date_to: "2026-09-30", comparison: { date_from: "2026-08-01", date_to: "2026-08-31" } };
    financialRows.transactions = [
      { user_id: "owner", dossier_id: "conversation", date: "2026-09-15", type: "income", amount: 80 },
      { user_id: "owner", dossier_id: "conversation", date: "2026-08-15", type: "income", amount: 40 },
      { dossier_id: "other", date: "2026-09-15", type: "income", amount: 999 },
      { dossier_id: null, user_id: "owner", date: "2026-08-15", type: "income", amount: 999 },
    ];
    const result = await runTool("conversation");
    expect(result.entrees_enregistrees).toBe(80);
    expect(result.comparaison.periode_reference.entrees_enregistrees).toBe(40);
    expect(mocks.receivables).toHaveBeenCalledWith("conversation");
  });
  it("rejects an invalid custom period without reading financial data", async () => {
    requestedTool = "get_financial_summary";
    toolInput = { period: "custom", date_from: "2026-09-30", date_to: "2026-09-01" };
    expect(await runTool()).toMatchObject({ statut: "unavailable" });
    expect(reads).toEqual([]);
  });
  it("does not invent a zero comparison when the second period fails", async () => {
    requestedTool = "get_financial_summary";
    toolInput = { period: "custom", date_from: "2026-09-01", date_to: "2026-09-30", comparison: { date_from: "2026-08-01", date_to: "2026-08-31" } };
    failRangeFrom = "2026-08-01";
    const result = await runTool();
    expect(result.statut).toBe("unavailable");
    expect(result).not.toHaveProperty("comparaison");
    expect(result).not.toHaveProperty("entrees_enregistrees");
  });

  it("separates movements from confirmed invoice payments, with links, dates and reconciliation", async () => {
    requestedTool = "get_financial_summary";
    toolInput = { period: "custom", date_from: "2026-09-01", date_to: "2026-09-30" };
    financialRows.transactions = [{ id: "tx", user_id: "owner", dossier_id: null, date: "2026-09-15", type: "income", amount: 100, currency: "MAD", description: "Virement Atlas" }];
    const payment = (id: string, extra = {}) => ({ id, company_id: "company", dossier_id: null, invoice_id: "invoice", date_paiement: "2026-09-15", montant: 20, allocation_status: "confirmed", payment_type: "encaissement", transaction_id: null, invoices: { id: "invoice", invoice_number: "F1", user_id: "owner", dossier_id: null, status: "sent", invoice_type: "facture", currency: "MAD", issue_date: "2026-08-01" }, ...extra });
    financialRows.invoice_payments = [payment("linked", { montant: 80, transaction_id: "tx" }), payment("manual", { montant: 30 }), payment("outside", { montant: 10, date_paiement: "2026-08-31" }), payment("suggested", { allocation_status: "suggested" }), payment("rejected", { allocation_status: "rejected" }), payment("refund", { payment_type: "decaissement" }), payment("other-company", { company_id: "other" }), payment("other-dossier", { dossier_id: "other" }), payment("no-invoice", { invoices: null })];
    const result = await runTool();
    expect(result).toMatchObject({ entrees_enregistrees: 100, encaissements_clients_confirmes: 110, flux_net: 100, nombre_reglements_clients: 2 });
    expect(result).not.toHaveProperty("encaissements_enregistres");
    expect(result.rapprochement).toMatchObject({ ecart_entrees_moins_encaissements_clients: -10, encaissements_clients_lies_a_une_entree_de_la_periode: 80, encaissements_clients_sans_lien_transaction: 30 });
    expect(result.sources.entrees_enregistrees.enregistrements[0]).toMatchObject({ id: "tx", lien: "/transactions?transaction_id=tx" });
    expect(result.sources.encaissements_clients_confirmes.enregistrements).toEqual(expect.arrayContaining([expect.objectContaining({ id: "manual", date: "2026-09-15", lien: "/factures/invoice" })]));
  });
  it("requires a finalized, owned customer invoice and respects both sides of dossier scope", async () => {
    requestedTool = "get_financial_summary";
    toolInput = { period: "custom", date_from: "2026-09-01", date_to: "2026-09-30" };
    const invoice = { id: "inv", user_id: "owner", dossier_id: "conversation", status: "sent", invoice_type: "facture", issue_date: "2026-08-01", currency: "MAD", invoice_number: "F1" };
    const payment = (id: string, extra = {}) => ({ id, invoice_id: "inv", dossier_id: "conversation", montant: 10, date_paiement: "2026-09-15", allocation_status: "confirmed", payment_type: "encaissement", transaction_id: null, invoices: invoice, ...extra });
    financialRows.invoice_payments = [payment("valid"), payment("other-owner", { invoices: { ...invoice, user_id: "other" } }), payment("draft", { invoices: { ...invoice, status: "draft" } }), payment("cancelled", { invoices: { ...invoice, status: "cancelled" } }), payment("credit", { invoices: { ...invoice, invoice_type: "avoir_client" } }), payment("wrong-document-dossier", { invoices: { ...invoice, dossier_id: "other" } }), payment("wrong-payment-dossier", { dossier_id: "other" }), payment("before", { date_paiement: "2026-08-31" }), payment("after", { date_paiement: "2026-10-01" })];
    const result = await runTool("conversation");
    expect(result.encaissements_clients_confirmes).toBe(10);
    expect(result.sources.encaissements_clients_confirmes.enregistrements).toEqual([expect.objectContaining({ id: "valid", lien: "/comptable-pro/dossiers/conversation/factures/inv" })]);
  });
  it("reads every payment page and compares customer receipts by payment date rather than invoice issue date", async () => {
    requestedTool = "get_financial_summary";
    toolInput = { period: "custom", date_from: "2026-09-01", date_to: "2026-09-30", comparison: { date_from: "2026-08-01", date_to: "2026-08-31" } };
    const payment = (id: string, date: string) => ({ id, company_id: "company", dossier_id: null, invoice_id: "old", montant: "0.10", date_paiement: date, allocation_status: "confirmed", payment_type: "encaissement", transaction_id: null, invoices: { id: "old", invoice_number: "OLD", user_id: "owner", dossier_id: null, status: "paid", invoice_type: "facture", issue_date: "2025-01-01", currency: "MAD" } });
    financialRows.invoice_payments = [...Array.from({ length: 501 }, (_, i) => payment(`september-${i}`, "2026-09-01")), payment("august", "2026-08-31")];
    const result = await runTool();
    expect(result).toMatchObject({ entrees_enregistrees: 0, encaissements_clients_confirmes: 50.1, nombre_reglements_clients: 501 });
    expect(result.comparaison.periode_reference.encaissements_clients_confirmes).toBe(0.1);
    expect(result.comparaison.ecarts.encaissements_clients_confirmes).toMatchObject({ ecart_mad: 50, variation_pourcent: 50000 });
    expect(result.sources.encaissements_clients_confirmes).toMatchObject({ total_count: 501, next_offset: 3, truncated: true });
  });

  it("never substitutes a zero customer receipt total when invoice-payment reads fail", async () => {
    requestedTool = "get_financial_summary";
    failingTable = "invoice_payments";
    const result = await runTool();
    expect(result).toMatchObject({ statut: "unavailable" });
    expect(result).not.toHaveProperty("encaissements_clients_confirmes");
  });
  it("paginates the actual records behind a metric with the matching total", async () => {
    requestedTool = "get_financial_records";
    toolInput = { period: "custom", date_from: "2026-09-01", date_to: "2026-09-30", metric: "entrees_enregistrees", offset: 20, limit: 20 };
    financialRows.transactions = Array.from({ length: 25 }, (_, i) => ({ id: `tx${i}`, user_id: "owner", dossier_id: null, date: "2026-09-15", type: "income", amount: 10, description: `Entrée ${i}` }));
    expect(await runTool()).toMatchObject({ mesure: "entrees_enregistrees", total_mad: 250, total_count: 25, offset: 20, next_offset: null, truncated: true, enregistrements: expect.any(Array) });
  });

  it("does not return a zero financial summary when the movement query fails", async () => {
    requestedTool = "get_financial_summary";
    financialError = true;
    const result = await runTool();
    expect(result.statut).toBe("unavailable");
    expect(result).not.toHaveProperty("entrees_enregistrees");
  });
});
