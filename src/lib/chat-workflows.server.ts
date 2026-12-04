import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { inspectCorrection, commitCorrection } from "@/lib/chat-corrections.server";
import { EmailDeliveryError, getEmailSenderChoices, getMohasibSenderChoice, prepareEmailDelivery } from "@/lib/business-email.server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { can } from "@/lib/rbac";
import { calculateAgentDueDate, matchAgentClient, type AgentClient } from "@/lib/chat-agent";
import { receivablesToday } from "@/lib/customer-receivables";
import { getCustomerReceivables } from "@/lib/customer-receivables.server";
import { getInvoiceNumberPrefix, getNextInvoiceDocumentNumber } from "@/lib/document-numbers";
import { createVersion, logAudit } from "@/lib/audit";
import { getRequestMeta } from "@/lib/request-meta";
import { PAYMENT_METHODS, isEmailPreview, isWorkflowExpired, emailFingerprint, invoicePreviewAmounts, reminderText, validateWorkflowDates, workflowMoney, type InvoiceOptions, type PaymentPreview, type EmailPreview, type InvoicePreview, type WorkflowAction, type WorkflowPayload } from "./chat-workflows";

type StoredAction = WorkflowAction & { actor_id: string; owner_id: string; company_id: string };
type Context = { actorId: string; actorEmail: string | null; ownerId: string; companyId: string; dossierId: string | null; conversationId: string };
export class WorkflowError extends Error {
  constructor(message: string, public status = 400, public code?: string) { super(message); }
}
const publicAction = (row: StoredAction): WorkflowAction => {
  return { id: row.id, conversation_id: row.conversation_id, dossier_id: row.dossier_id, kind: row.kind, status: row.status, payload: row.payload, result: row.result, created_at: row.created_at, updated_at: row.updated_at, expires_at: row.payload.kind === "invoice_draft" && !row.payload.issue_on_create ? row.expires_at : null };
};
function requireData<T>(result: { data: T | null; error: { message: string } | null }, message: string): T {
  if (result.error || !result.data) throw new WorkflowError(message, 503);
  return result.data;
}
async function context(conversationId: string, dossierId: string | null): Promise<Context> {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) throw new WorkflowError("Connectez-vous pour continuer.", 401);
  const ownerId = await resolveAccountOwnerId(user.id);
  const admin = createAdminClient();
  const conversation = await db.from("chat_conversations").select("id").eq("id", conversationId).eq("user_id", user.id).maybeSingle();
  if (conversation.error || !conversation.data) throw new WorkflowError("Conversation introuvable.", 404);
  const company = requireData(await admin.from("companies").select("id").eq("user_id", ownerId).maybeSingle(), "Compte introuvable.");
  const memberships = requireData(await admin.from("user_memberships").select("dossier_id").eq("user_id", user.id).eq("status", "active").eq("role_name", "client_portal"), "Accès indisponibles.");
  if (memberships.length && (!dossierId || !memberships.some((m) => m.dossier_id === dossierId))) throw new WorkflowError("Accès refusé à cet espace.", 403);
  if (dossierId) {
    const dossier = await admin.from("dossiers").select("id").eq("id", dossierId).eq("fiduciaire_user_id", ownerId).maybeSingle();
    if (dossier.error || !dossier.data) throw new WorkflowError("Dossier introuvable.", 403);
  }
  return { actorId: user.id, actorEmail: user.email ?? null, ownerId, companyId: company.id, dossierId, conversationId };
}
async function permission(ctx: Context, kind: WorkflowPayload["kind"]) {
  const scope = { userId: ctx.actorId, companyId: ctx.companyId, dossierId: ctx.dossierId, scope: ctx.dossierId ? "comptable_pro" as const : "business" as const };
  const checks = kind === "invoice_correction" ? [["invoice", "read"], ["invoice", "create"], ["accounting", "read"]] : kind === "record_payment" ? [["invoice", "read"], ["accounting", "read"], ["accounting", "create"]] : kind === "invoice_draft" ? [["invoice", "read"], ["invoice", "create"]] : [["invoice", "read"], ["invoice", "send"], ...(kind === "payment_reminder" ? [["accounting", "read"]] : [])];
  for (const [resource, action] of checks) if (!await can(scope, resource, action)) throw new WorkflowError("Vous n’avez pas la permission d’effectuer cette action dans cet espace.", 403);
}
async function resolveClient(ctx: Context, name: string) {
  const admin = createAdminClient();
  const clients: AgentClient[] = [];
  for (let offset = 0; ; offset += 500) {
    let query = admin.from("clients").select("id,name,email,billing_email,invoice_payment_delay").eq("user_id", ctx.ownerId).order("id").range(offset, offset + 499);
    query = ctx.dossierId ? query.eq("dossier_id", ctx.dossierId) : query.is("dossier_id", null);
    const page = requireData(await query, "Clients indisponibles.");
    clients.push(...page);
    if (page.length < 500) break;
  }
  const match = matchAgentClient(name, clients);
  if (match.status === "ambiguous") throw new WorkflowError(`Plusieurs clients correspondent : ${match.clients.map((client) => client.name).join(", ")}. Précisez le nom complet.`);
  if (match.status !== "matched") throw new WorkflowError("Client introuvable. Précisez son nom et ses informations pour le créer ici avant de continuer la facture.", 404, "client_not_found");
  return match.client;
}
async function invoicePreview(ctx: Context, input: Record<string, unknown>): Promise<InvoicePreview> {
  const client = await resolveClient(ctx, String(input.client_name ?? ""));
  const admin = createAdminClient();
  const config: { tva_assujetti?: boolean; regime_tva?: string; taux_tva_defaut?: number; invoice_payment_delay?: string } = ctx.dossierId
    ? requireData(await admin.from("dossiers").select("invoice_payment_delay,taux_tva_defaut,regime_tva").eq("id", ctx.dossierId).eq("fiduciaire_user_id", ctx.ownerId).maybeSingle(), "Configuration du dossier indisponible.")
    : requireData(await admin.from("companies").select("invoice_payment_delay,tva_assujetti").eq("id", ctx.companyId).maybeSingle(), "Configuration de l’entreprise indisponible.");
  const defaultTax = config.tva_assujetti === false || config.regime_tva === "exonere" ? 0 : Number(config.taux_tva_defaut ?? 20);
  const taxRate = input.tax_rate === undefined ? defaultTax : Number(input.tax_rate);
  const issue = receivablesToday();
  const due = typeof input.due_date === "string" ? input.due_date : calculateAgentDueDate(issue, client.invoice_payment_delay ?? config.invoice_payment_delay);
  validateWorkflowDates(issue, due);
  return { kind: "invoice_draft", client_id: client.id, client_name: client.name, client_email: client.billing_email ?? client.email ?? null, issue_date: issue, due_date: due, ...invoicePreviewAmounts(input, taxRate) };
}
async function reminderPreview(ctx: Context, input: Record<string, unknown>): Promise<EmailPreview> {
  const client = await resolveClient(ctx, String(input.client_name ?? ""));
  const receivables = await getCustomerReceivables(ctx.dossierId);
  if (!("invoices" in receivables)) throw new WorkflowError(receivables.message, receivables.status === "forbidden" ? 403 : 503);
  const invoices = receivables.invoices.filter((invoice) => invoice.client_id === client.id && invoice.remaining > 0 && invoice.overdue).map((invoice) => ({ id: invoice.id, number: invoice.invoice_number, remaining: invoice.remaining, received: invoice.received, credited: invoice.credited, due_date: invoice.due_date }));
  if (!invoices.length) throw new WorkflowError("Ce client n’a aucune facture échue avec un solde restant. Aucune relance à envoyer.", 409);
  const admin = createAdminClient();
  const company = requireData(await admin.from("companies").select("raison_sociale").eq("id", ctx.companyId).maybeSingle(), "Entreprise indisponible.");
  const dossier = ctx.dossierId ? requireData(await admin.from("dossiers").select("raison_sociale").eq("id", ctx.dossierId).maybeSingle(), "Dossier indisponible.") : null;
  const tone = input.tone === "firm" ? "firm" : "friendly";
  return { kind: "payment_reminder", client_id: client.id, client_name: client.name, recipient: client.email ?? "", subject: `Rappel de règlement — ${dossier?.raison_sociale || company.raison_sociale || "Votre facture"}`, message: reminderText(client.name, invoices, dossier?.raison_sociale || company.raison_sociale || "", tone), tone, invoices, total: invoices.reduce((sum, invoice) => sum + Math.round(invoice.remaining * 100), 0) / 100, as_of: receivables.as_of, fingerprint: emailFingerprint(invoices) };
}
async function invoiceEmailSource(ctx: Context, id: string) {
  const admin = createAdminClient();
  let query = admin.from("invoices").select("*,clients(*)").eq("id", id).eq("user_id", ctx.ownerId);
  query = ctx.dossierId ? query.eq("dossier_id", ctx.dossierId) : query.is("dossier_id", null);
  const invoice = requireData(await query.maybeSingle(), "Facture introuvable.");
  if (!["sent", "overdue", "partiellement_payee", "paid"].includes(invoice.status) || invoice.invoice_type !== "facture") throw new WorkflowError("Émettez d’abord cette facture depuis Mohasib avant de préparer son envoi.", 409);
  const company = requireData(await admin.from("companies").select("*").eq("id", ctx.companyId).maybeSingle(), "Entreprise introuvable.");
  const branding = ctx.dossierId ? requireData(await admin.from("dossiers").select("*").eq("id", ctx.dossierId).eq("fiduciaire_user_id", ctx.ownerId).maybeSingle(), "Identité du dossier indisponible.") : company;
  const fingerprint = createHash("sha256").update(JSON.stringify({ invoice, branding: Object.fromEntries(Object.entries(branding).filter(([key]) => !/^(gmail_|outlook_)/.test(key))) })).digest("hex");
  return { invoice, company: branding, fingerprint };
}
async function invoiceEmailPreview(ctx: Context, input: Record<string, unknown>): Promise<EmailPreview> {
  const { invoice, company, fingerprint } = await invoiceEmailSource(ctx, String(input.invoice_id ?? ""));
  return { kind: "invoice_email", client_id: invoice.client_id, client_name: invoice.clients?.name ?? "Client", recipient: invoice.clients?.billing_email ?? invoice.clients?.email ?? "", subject: `Facture ${invoice.invoice_number} — ${company.raison_sociale || "Mohasib"}`, message: `Bonjour ${invoice.clients?.name ?? ""},\n\nVeuillez trouver ci-joint la facture ${invoice.invoice_number} d’un montant de ${workflowMoney(Number(invoice.total))}.\n\nCordialement,\n${company.raison_sociale ?? ""}`, tone: "friendly", invoices: [{ id: invoice.id, number: invoice.invoice_number, remaining: Number(invoice.total), received: 0, credited: 0, due_date: invoice.due_date }], total: Number(invoice.total), as_of: receivablesToday(), fingerprint };
}
async function previewSenderMetadata(ctx: Context) {
  try { return { senders: await getEmailSenderChoices(ctx), senders_unavailable: false }; }
  catch {
    try { return { senders: [await getMohasibSenderChoice(ctx)], senders_unavailable: true }; }
    catch { return { senders: [], senders_unavailable: true }; }
  }
}

function invoiceCreationId(ctx: Context, payload: InvoicePreview, newRequestKey?: string) {
  const content = { client_id: payload.client_id, issue_date: payload.issue_date, due_date: payload.due_date, tax_rate: payload.tax_rate, items: payload.items, ...(payload.discount_type ? { discount_type: payload.discount_type, discount_mode: payload.discount_mode, discount_value: payload.discount_value } : {}), ...(payload.vat_treatment ? { vat_treatment: payload.vat_treatment } : {}) };
  const hash = createHash("sha256").update(JSON.stringify([ctx.actorId, ctx.ownerId, ctx.companyId, ctx.dossierId, ctx.conversationId, content, newRequestKey ?? null])).digest("hex");
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}
async function readScopedAction(ctx: Context, id: string) {
  let query = createAdminClient().from("chat_workflow_actions").select("*").eq("id", id).eq("actor_id", ctx.actorId).eq("owner_id", ctx.ownerId).eq("company_id", ctx.companyId).eq("conversation_id", ctx.conversationId);
  query = ctx.dossierId ? query.eq("dossier_id", ctx.dossierId) : query.is("dossier_id", null);
  const result = await query.maybeSingle();
  if (result.error) throw new WorkflowError("L’état de la création précédente est indisponible.", 503);
  return result.data as StoredAction | null;
}
async function store(ctx: Context, payload: WorkflowPayload, stableId?: string) {
  if (stableId) {
    const existing = await readScopedAction(ctx, stableId);
    if (existing) return publicAction(existing);
  }
  if (isEmailPreview(payload)) payload = { ...payload, ...await previewSenderMetadata(ctx), sender: undefined };
  const admin = createAdminClient();
  let unresolved = admin.from("chat_workflow_actions").select("id").eq("conversation_id", ctx.conversationId).eq("actor_id", ctx.actorId).eq("kind", payload.kind).eq("status", "processing").eq("payload->>client_id", payload.client_id).limit(1);
  unresolved = ctx.dossierId ? unresolved.eq("dossier_id", ctx.dossierId) : unresolved.is("dossier_id", null);
  const previous = await unresolved.maybeSingle();
  if (previous.error) throw new WorkflowError("L’état des actions précédentes est indisponible.", 503);
  if (previous.data) throw new WorkflowError("Une action pour ce client reste à vérifier dans cette conversation. Vérifiez son résultat avant de préparer une nouvelle action.", 409);
  const inserted = await admin.from("chat_workflow_actions").insert({
    id: stableId ?? randomUUID(), conversation_id: ctx.conversationId, actor_id: ctx.actorId, owner_id: ctx.ownerId,
    company_id: ctx.companyId, dossier_id: ctx.dossierId, kind: payload.kind, payload,
  }).select("*").single();
  if (inserted.error?.code === "23505" && stableId) {
    const existing = await readScopedAction(ctx, stableId);
    if (existing) return publicAction(existing);
  }
  const row = requireData(inserted, "L’aperçu n’a pas pu être enregistré. Vérifiez la migration des actions de chat.") as StoredAction;
  if (payload.kind === "invoice_draft" && payload.issue_on_create) return publicAction(row);
  // A revised preview replaces previous pending previews of the same workflow.
  let cancelQuery = admin.from("chat_workflow_actions").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("conversation_id", ctx.conversationId).eq("actor_id", ctx.actorId).eq("kind", payload.kind).eq("status", "pending").neq("id", row.id);
  cancelQuery = ctx.dossierId ? cancelQuery.eq("dossier_id", ctx.dossierId) : cancelQuery.is("dossier_id", null);
  const cancelled = await cancelQuery;
  if (cancelled.error) throw new WorkflowError("Les anciens aperçus n’ont pas pu être remplacés.", 503);
  return publicAction(row);
}
export async function prepareWorkflow(kind: WorkflowPayload["kind"], input: Record<string, unknown>, conversationId: string, dossierId: string | null) {
  if (kind === "invoice_correction") throw new WorkflowError("Utilisez la préparation de correction dédiée pour inspecter la facture.");
  const ctx = await context(conversationId, dossierId);
  await permission(ctx, kind);
  const payload = kind === "invoice_draft" ? await invoicePreview(ctx, input) : kind === "payment_reminder" ? await reminderPreview(ctx, input) : kind === "record_payment" ? await paymentPreview(ctx, input) : await invoiceEmailPreview(ctx, input);
  if (isEmailPreview(payload)) {
    if (typeof input.recipient === "string") payload.recipient = input.recipient.trim();
    if (typeof input.subject === "string") payload.subject = input.subject.trim();
    if (typeof input.message === "string" && input.message.trim()) payload.message = input.message;
    // Missing client email is allowed in an editable preview, never at send time.
    validateEmail({ ...payload, recipient: payload.recipient || "missing@example.invalid" });
  }
  return store(ctx, payload);
}
export async function prepareInvoiceCorrection(input: Record<string, unknown>, conversationId: string, dossierId: string | null) {
  const ctx = await context(conversationId, dossierId);
  await permission(ctx, "invoice_correction");
  const inspection = await inspectCorrection(input, { ...ctx, turnAt: new Date().toISOString() });
  if (!inspection.payload) return inspection.details!;
  return { statut: "awaiting_user_review", action: await store(ctx, inspection.payload), message: "Correction préparée. Seule la confirmation par bouton modifie le brouillon ou émet l’avoir." };
}
// Direct creation is a separate tool: preview-only requests never reach this path.
export async function createIssuedInvoice(input: Record<string, unknown>, conversationId: string, dossierId: string | null, request: Request, options: { newInvoice?: boolean; requestKey?: string } = {}) {
  const ctx = await context(conversationId, dossierId);
  await permission(ctx, "invoice_draft");
  await requireIssuancePermission(ctx);
  const payload = { ...await invoicePreview(ctx, input), issue_on_create: true };
  if (payload.items.some(line => line.tva_rate === 0) && !payload.vat_treatment) throw new WorkflowError("Précisez le traitement des lignes à TVA 0 % : hors champ, exonération avec ou sans droit à déduction, ou suspension. Aucune facture créée.");
  const id = invoiceCreationId(ctx, payload, options.newInvoice ? options.requestKey ?? randomUUID() : undefined);
  const action = await store(ctx, payload, id);
  return resumeInvoiceCreation(action.id, conversationId, dossierId, request);
}
// Resolve reuse from an authorized server snapshot, never copied model prices.
export async function reuseInvoiceDetails(input: Record<string, unknown>, conversationId: string, dossierId: string | null) {
  const ctx = await context(conversationId, dossierId);
  await permission(ctx, "invoice_draft");
  if (input.reuse_action_id && input.reuse_invoice_id) throw new WorkflowError("Choisissez une seule facture ou un seul aperçu de référence.");
  let p: InvoiceOptions & Pick<InvoicePreview, "client_name" | "items" | "tax_rate" | "due_date">;
  if (typeof input.reuse_action_id === "string") {
    const source = await readScopedAction(ctx, input.reuse_action_id);
    if (!source || source.status === "cancelled") throw new WorkflowError("Les prestations de référence ne sont plus disponibles dans cette conversation.", 404);
    if (source.payload.kind === "invoice_correction" && source.status === "completed") p = { client_name: source.payload.client_name, items: source.payload.corrected_items, tax_rate: source.payload.tax_rate, due_date: source.payload.due_date ?? "" };
    else if (source.payload.kind === "invoice_draft") p = source.payload;
    else throw new WorkflowError("Les prestations de référence ne sont plus disponibles dans cette conversation.", 404);
  } else if (typeof input.reuse_invoice_id === "string") {
    let query = createAdminClient().from("invoices").select("*,clients(name)").eq("id", input.reuse_invoice_id).eq("user_id", ctx.ownerId);
    query = ctx.dossierId ? query.eq("dossier_id", ctx.dossierId) : query.is("dossier_id", null);
    const invoice = requireData(await query.maybeSingle(), "Facture de référence introuvable dans cet espace.");
    if (invoice.invoice_type !== "facture" || invoice.status === "cancelled" || (invoice.currency ?? "MAD") !== "MAD" || !Array.isArray(invoice.items)) throw new WorkflowError("Les options de cette facture ne peuvent pas être reprises automatiquement. Utilisez l’éditeur de factures.", 409);
    const client = Array.isArray(invoice.clients) ? invoice.clients[0] : invoice.clients;
    if (!client?.name) throw new WorkflowError("Précisez le client de la facture à créer.");
    p = { client_name: client.name, items: invoice.items, tax_rate: Number(invoice.tax_rate), due_date: invoice.due_date, discount_type: invoice.discount_type, discount_mode: invoice.discount_mode, discount_value: invoice.discount_value, vat_treatment: invoice.vat_treatment };
    if (Number(invoice.discount_amount ?? 0) > 0 && !invoice.discount_type) throw new WorkflowError("Les paramètres de réduction de cette facture sont incomplets. Précisez la réduction à appliquer.", 409);
  } else throw new WorkflowError("Précisez l’aperçu ou la facture dont les prestations doivent être reprises.");
  let items = p.items;
  if (input.items !== undefined && input.quantity !== undefined) throw new WorkflowError("Précisez les lignes complètes ou une quantité unique, pas les deux.");
  if (input.quantity !== undefined) {
    if (items.length !== 1) throw new WorkflowError("Plusieurs prestations figurent sur la facture. Précisez quelle ligne doit changer de quantité.");
    items = items.map(line => ({ ...line, quantity: Number(input.quantity) }));
  }
  // A requested common rate overrides inherited line rates; otherwise preserve mixed VAT.
  if (input.tax_rate !== undefined && input.items === undefined) items = items.map(line => ({ ...line, tva_rate: Number(input.tax_rate) }));
  const fallbackTax = [0, 7, 10, 14, 20].includes(p.tax_rate) ? p.tax_rate : 20;
  return { client_name: p.client_name, tax_rate: fallbackTax, due_date: p.due_date, discount_type: p.discount_type, discount_mode: p.discount_mode, discount_value: input.discount_type === "none" ? 0 : p.discount_value, vat_treatment: p.vat_treatment, ...input, items: input.items ?? items };
}
export async function resumeInvoiceCreation(actionId: string | undefined, conversationId: string, dossierId: string | null, request: Request): Promise<WorkflowAction> {
  const ctx = await context(conversationId, dossierId);
  await permission(ctx, "invoice_draft");
  await requireIssuancePermission(ctx);
  if (!actionId) {
    let query = createAdminClient().from("chat_workflow_actions").select("id").eq("conversation_id", conversationId).eq("actor_id", ctx.actorId).eq("owner_id", ctx.ownerId).eq("company_id", ctx.companyId).eq("kind", "invoice_draft").eq("payload->>issue_on_create", "true").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1);
    query = dossierId ? query.eq("dossier_id", dossierId) : query.is("dossier_id", null);
    const row = requireData(await query.maybeSingle(), "Aucune création de facture à reprendre dans cette conversation.");
    actionId = row.id;
  }
  const action = await readScopedAction(ctx, actionId!);
  if (!action || action.payload.kind !== "invoice_draft" || !action.payload.issue_on_create) throw new WorkflowError("Création de facture introuvable dans cette conversation.", 404);
  if (action.status === "completed") return publicAction(action);
  if (action.status === "cancelled") return { ...publicAction(action), notice: "Cette création a été annulée. Demandez explicitement une nouvelle facture si nécessaire." };
  try {
    if (action.status === "pending") return await actOnWorkflow(action.id, "confirm", {}, request);
    // Recovery never resets a live claim. Both attempts use the same invoice
    // primary key; issuance is locked and atomic in the existing accounting RPC.
    const result = await saveInvoice(ctx, action, action.payload, request);
    const completed = await createAdminClient().rpc("complete_chat_workflow_action", { p_action_id: action.id, p_actor_id: ctx.actorId, p_result: result });
    if (completed.error || !completed.data) return { ...publicAction(action), status: "completed", result, notice: "Facture récupérée. Son historique reste à synchroniser ; conservez sa référence." };
    return publicAction(completed.data as StoredAction);
  } catch (error) {
    const current = await readScopedAction(ctx, action.id);
    if (!current) throw error;
    return { ...publicAction(current), notice: error instanceof Error ? error.message : "La création n’a pas pu être terminée. Reprenez cette même action." };
  }
}
async function requireIssuancePermission(ctx: Context) {
  if (!await can({ userId: ctx.actorId, companyId: ctx.companyId, dossierId: ctx.dossierId, scope: ctx.dossierId ? "comptable_pro" : "business" }, "accounting", "create")) {
    throw new WorkflowError("Vous n’avez pas la permission d’émettre et comptabiliser cette facture.", 403);
  }
}
export async function listWorkflowActions(conversationId: string, dossierId: string | null) {
  const ctx = await context(conversationId, dossierId);
  const rows = requireData(await createAdminClient().from("chat_workflow_actions").select("*").eq("conversation_id", conversationId).eq("actor_id", ctx.actorId).order("created_at"), "Actions indisponibles.") as StoredAction[];
  const allowed = new Map<string, boolean>();
  const result: WorkflowAction[] = [];
  for (const row of rows) {
    if (row.owner_id !== ctx.ownerId || row.company_id !== ctx.companyId || row.dossier_id !== ctx.dossierId) continue;
    if (!allowed.has(row.kind)) {
      try { await permission(ctx, row.kind); allowed.set(row.kind, true); } catch { allowed.set(row.kind, false); }
    }
    if (allowed.get(row.kind)) {
      const action = publicAction(row);
      if (action.status === "pending" && isEmailPreview(action.payload)) action.payload = { ...action.payload, ...await previewSenderMetadata(ctx) };
      result.push(action);
    }
  }
  return result;
}
async function saveInvoice(ctx: Context, action: StoredAction, payload: InvoicePreview, request: Request) {
  const admin = createAdminClient();
  // A deterministic invoice ID makes retries safe even if persistence of the receipt fails.
  let existingQuery = admin.from("invoices").select("*").eq("id", action.id).eq("user_id", ctx.ownerId);
  existingQuery = ctx.dossierId ? existingQuery.eq("dossier_id", ctx.dossierId) : existingQuery.is("dossier_id", null);
  const existing = await existingQuery.maybeSingle();
  if (existing.error) throw new WorkflowError("Vérification de la facture indisponible.", 503);
  let invoice = existing.data;
  if (!invoice) {
    let clientQuery = admin.from("clients").select("id").eq("id", payload.client_id).eq("user_id", ctx.ownerId);
    clientQuery = ctx.dossierId ? clientQuery.eq("dossier_id", ctx.dossierId) : clientQuery.is("dossier_id", null);
    const client = await clientQuery.maybeSingle();
    if (client.error || !client.data) throw new WorkflowError("Le client n’est plus disponible dans cet espace.", 409);
    validateWorkflowDates(payload.issue_date, payload.due_date);
    const prefix = await getInvoiceNumberPrefix(admin, { userId: ctx.ownerId, dossierId: ctx.dossierId });
    for (let attempt = 0; attempt < 3; attempt++) {
      const number = await getNextInvoiceDocumentNumber(admin, { prefix, userId: ctx.ownerId, dossierId: ctx.dossierId });
      const inserted = await admin.from("invoices").insert({ id: action.id, user_id: ctx.ownerId, dossier_id: ctx.dossierId, client_id: payload.client_id, invoice_number: number, invoice_type: "facture", status: "draft", issue_date: payload.issue_date, due_date: payload.due_date, subtotal: payload.subtotal, tax_rate: payload.tax_rate, tax_amount: payload.tax_amount, total: payload.total, currency: "MAD", discount_type: payload.discount_type ?? null, discount_mode: payload.discount_mode ?? null, discount_value: payload.discount_value ?? 0, discount_amount: payload.discount_amount ?? 0, vat_treatment: payload.vat_treatment ?? null, items: payload.items, notes: "Brouillon préparé et confirmé dans Mohasib Agent." }).select("*").single();
      if (!inserted.error && inserted.data) { invoice = inserted.data; break; }
      if (inserted.error?.code === "23505") {
        let racedQuery = admin.from("invoices").select("*").eq("id", action.id).eq("user_id", ctx.ownerId);
        racedQuery = ctx.dossierId ? racedQuery.eq("dossier_id", ctx.dossierId) : racedQuery.is("dossier_id", null);
        const raced = await racedQuery.maybeSingle();
        if (raced.error) throw new WorkflowError("Vérification de la facture indisponible.", 503);
        if (raced.data) { invoice = raced.data; break; }
      }
      if (inserted.error?.code !== "23505") throw new WorkflowError(/trial_limit_reached/i.test(inserted.error?.message ?? "") ? "La limite de factures de votre forfait est atteinte." : "Le brouillon n’a pas pu être enregistré.", 409);
    }
    if (!invoice) throw new WorkflowError("La numérotation de la facture a échoué. Réessayez.", 409);
    // Financial operation has succeeded. Audit failure must not misreport it as unsaved.
    await Promise.allSettled([
      createVersion("invoice", invoice.id, invoice, ctx.actorId, ctx.actorEmail, "CREATE", "Brouillon confirmé dans Mohasib Agent"),
      logAudit({ userId: ctx.actorId, userEmail: ctx.actorEmail, companyId: ctx.companyId, dossierId: ctx.dossierId, action: "CREATE", entityType: "invoice", entityId: invoice.id, entityLabel: invoice.invoice_number, newValues: { ...invoice, workflow_action_id: action.id }, ...getRequestMeta(request) }),
    ]);
  }
  if (payload.issue_on_create) {
    if (invoice.status === "draft") {
      // Reuse the same authenticated accounting endpoint as the invoice UI.
      // It enforces resource permissions, dossier access and closed periods.
      const { POST } = await import("@/app/api/accounting/book/route");
      const { NextRequest } = await import("next/server");
      const response = await POST(new NextRequest(new URL("/api/accounting/book", request.url), {
        method: "POST", headers: new Headers({ ...Object.fromEntries(request.headers), "Content-Type": "application/json" }),
        body: JSON.stringify({ type: "invoice", invoiceId: invoice.id, dossierId: ctx.dossierId || undefined, finalizeDraft: true }),
      }));
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        let check = admin.from("invoices").select("status").eq("id", invoice.id).eq("user_id", ctx.ownerId);
        check = ctx.dossierId ? check.eq("dossier_id", ctx.dossierId) : check.is("dossier_id", null);
        const fresh = await check.maybeSingle();
        if (fresh.error || !["sent", "overdue", "partiellement_payee", "paid"].includes(fresh.data?.status)) throw new WorkflowError(error.message || error.error || "La facture est enregistrée, mais son émission n’a pas pu être terminée.", response.status);
      }
    } else if (!["sent", "overdue", "partiellement_payee", "paid"].includes(invoice.status)) {
      throw new WorkflowError("L’état de la facture ne permet pas son émission.", 409);
    }
  }
  return { invoice_id: invoice.id, number: invoice.invoice_number, href: ctx.dossierId ? `/comptable-pro/dossiers/${ctx.dossierId}/factures/${invoice.id}` : `/factures/${invoice.id}`, ...(payload.issue_on_create ? { issued: true, pdf_url: `/api/invoices/${encodeURIComponent(invoice.id)}/pdf` } : {}), completed_at: new Date().toISOString() };
}
function validateEmail(payload: EmailPreview) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.recipient) || payload.recipient.length > 254 || /[\r\n]/.test(payload.subject) || !payload.subject.trim() || payload.subject.length > 200 || !payload.message.trim() || payload.message.length > 10_000) throw new WorkflowError("Vérifiez le destinataire, l’objet et le message.");
}
export async function actOnWorkflow(id: string, operation: string, input: Record<string, unknown>, request: Request) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) throw new WorkflowError("Connectez-vous pour continuer.", 401);
  const admin = createAdminClient();
  const found = await admin.from("chat_workflow_actions").select("*").eq("id", id).eq("actor_id", user.id).maybeSingle();
  if (found.error) throw new WorkflowError("Actions indisponibles.", 503);
  if (!found.data) throw new WorkflowError("Action introuvable.", 404);
  const action = found.data as StoredAction;
  const ctx = await context(action.conversation_id, action.dossier_id);
  if (ctx.ownerId !== action.owner_id || ctx.companyId !== action.company_id) throw new WorkflowError("Accès refusé.", 403);
  await permission(ctx, action.kind);
  if (action.payload.kind === "invoice_correction") {
    if (operation === "status") return publicAction(action);
    if (operation === "confirm") {
      if (action.status === "completed") return publicAction(action);
      try {
        const completed = await commitCorrection(action as StoredAction & { payload: import("./chat-workflows").CorrectionPreview }, { ...ctx, turnAt: new Date().toISOString() });
        await Promise.allSettled([logAudit({ userId: ctx.actorId, userEmail: ctx.actorEmail, companyId: ctx.companyId, dossierId: ctx.dossierId, action: "UPDATE", entityType: "invoice", entityId: action.payload.invoice_id, entityLabel: action.payload.invoice_number, newValues: completed.result, ...getRequestMeta(request) })]);
        return publicAction(completed as StoredAction);
      } catch (error) {
        const text = error instanceof Error ? error.message : "";
        if (/correction_source_changed/.test(text)) throw new WorkflowError("La facture, ses règlements ou ses avoirs ont changé. Demandez un nouvel aperçu de correction avant de confirmer.", 409);
        if (/period_locked/.test(text)) throw new WorkflowError("La période de l’avoir est verrouillée. Aucune correction appliquée.", 423);
        if (/trial_limit_reached/.test(text)) throw new WorkflowError("La limite de documents de votre forfait est atteinte. Aucune correction appliquée.", 403);
        if (error instanceof Error && "status" in error && error.status === 403) throw new WorkflowError(text, 403);
        if (/correction_(evidence_invalid|draft_not_editable|invoice_unavailable|credit_invalid)/.test(text)) throw new WorkflowError("La facture, ses règlements ou ses avoirs nécessitent une vérification. Aucune correction appliquée.", 409);
        throw new WorkflowError("Correction non confirmée. Vérifiez le statut de cette même action avant de réessayer.", 503);
      }
    }
    if (operation === "cancel" && action.status === "pending") {
      const result = await admin.from("chat_workflow_actions").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", id).eq("status", "pending").select("*").maybeSingle();
      return publicAction(requireData(result, "Cette correction est déjà en cours.") as StoredAction);
    }
    throw new WorkflowError("Demandez une nouvelle correction dans la conversation pour modifier cet aperçu.");
  }
  if (action.payload.kind === "record_payment") {
    if (operation === "status") return publicAction(action);
    if (operation === "confirm") return confirmPayment(ctx, action, request);
    if (action.status !== "pending") throw new WorkflowError("Ce règlement ne peut plus être modifié.", 409);
    if (operation === "revise") return store(ctx, await paymentPreview(ctx, { ...action.payload, ...input, invoice_id: action.payload.invoice_id }));
    if (operation === "cancel") {
      const result = await admin.from("chat_workflow_actions").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", id).eq("status", "pending").select("*").maybeSingle();
      return publicAction(requireData(result, "Ce règlement est déjà en cours.") as StoredAction);
    }
    throw new WorkflowError("Action indisponible pour ce règlement.");
  }
  if (operation === "resume") return resumeInvoiceCreation(action.id, action.conversation_id, action.dossier_id, request);
  if (operation === "status") {
    if (action.status === "pending" && isEmailPreview(action.payload)) action.payload = { ...action.payload, ...await previewSenderMetadata(ctx) };
    return publicAction(action);
  }
  if (operation === "prepare_email" && action.status === "completed" && action.result?.invoice_id) return prepareWorkflow("invoice_email", { invoice_id: action.result.invoice_id }, action.conversation_id, action.dossier_id);
  if (operation === "confirm" && action.status === "completed") return publicAction(action);
  if (action.status !== "pending") throw new WorkflowError(action.status === "processing" ? "Cette action est en cours. Rechargez la conversation pour vérifier son résultat." : "Cet aperçu a été remplacé ou annulé.", 409);
  if (isWorkflowExpired(action) && !(action.payload.kind === "invoice_draft" && action.payload.issue_on_create)) throw new WorkflowError("Cet aperçu a expiré. Demandez un nouvel aperçu avant de continuer.", 409);
  if (operation === "cancel") {
    const result = await admin.from("chat_workflow_actions").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", id).eq("status", "pending").select("*").maybeSingle();
    return publicAction(requireData(result, "Cette action est déjà en cours.") as StoredAction);
  }
  if (operation === "revise") {
    if (action.payload.kind === "invoice_draft") {
      if (action.payload.issue_on_create) throw new WorkflowError("Modifiez cette facture depuis sa fiche ; sa création a déjà commencé.", 409);
      const original = action.payload;
      const revisedItems = input.items ?? (input.tax_rate !== undefined ? original.items.map(line => ({ ...line, tva_rate: Number(input.tax_rate) })) : original.items);
      return store(ctx, await invoicePreview(ctx, { ...original, ...input, ...(input.discount_type === "none" ? { discount_value: 0 } : {}), client_name: original.client_name, items: revisedItems, tax_rate: input.tax_rate ?? ([0, 7, 10, 14, 20].includes(original.tax_rate) ? original.tax_rate : 20) }));
    }
    const payload: EmailPreview = { ...action.payload, recipient: String(input.recipient ?? action.payload.recipient).trim(), subject: String(input.subject ?? action.payload.subject).trim(), message: String(input.message ?? action.payload.message) };
    validateEmail(payload);
    return store(ctx, payload);
  }
  if (operation !== "confirm") throw new WorkflowError("Action inconnue.");
  if (action.payload.kind === "invoice_draft" && action.payload.issue_on_create) await requireIssuancePermission(ctx);
  let delivery: Awaited<ReturnType<typeof prepareEmailDelivery>> | undefined;
  if (isEmailPreview(action.payload)) {
    validateEmail(action.payload);
    // Reminder content is the owner's saved draft. Payment recording can lag
    // reality; confirmation sends this snapshot without recalculating balances.
    if (action.payload.kind === "invoice_email") {
      let fresh: EmailPreview;
      try {
        fresh = await invoiceEmailPreview(ctx, { invoice_id: action.payload.invoices[0].id });
      } catch (error) {
        if (!(error instanceof WorkflowError) || error.status !== 409) throw error;
        const cancelled = await admin.from("chat_workflow_actions").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("id", id).eq("status", "pending").select("*").maybeSingle();
        return { ...publicAction(requireData(cancelled, "L’action est déjà en cours.") as StoredAction), notice: error.message };
      }
      if (fresh.fingerprint !== action.payload.fingerprint) {
        const replacement = await store(ctx, fresh);
        return { ...replacement, notice: "Les données ont changé. Vérifiez le nouvel aperçu avant de confirmer." };
      }
    }
    try {
      delivery = await prepareEmailDelivery(ctx, input.sender, input.sender_email, input.sender_reply_to);
    } catch (error) {
      if (error instanceof EmailDeliveryError) throw new WorkflowError(error.message, error.status);
      throw new WorkflowError("Les adresses d’envoi ne peuvent pas être vérifiées actuellement.", 503);
    }
    action.payload = { ...action.payload, sender: delivery.choice };
  }
  // Compare-and-set: two clicks or concurrent requests cannot both execute.
  const claimed = await admin.from("chat_workflow_actions").update({ status: "processing", payload: action.payload, updated_at: new Date().toISOString() }).eq("id", id).eq("status", "pending").select("id").maybeSingle();
  if (claimed.error || !claimed.data) throw new WorkflowError("Cette action est déjà en cours ou a été remplacée.", 409);
  let executed = false;
  let deliveryUncertain = false;
  try {
    let result: NonNullable<WorkflowAction["result"]>;
    if (action.payload.kind === "invoice_draft") result = await saveInvoice(ctx, action, action.payload, request);
    else {
      const payload = action.payload;
      let attachments: { filename: string; content: Buffer }[] | undefined;
      if (payload.kind === "invoice_email") {
        // Reuse the authenticated PDF route, including its dossier branding and access checks.
        const { GET } = await import("@/app/api/invoices/[id]/pdf/route");
        const pdf = await GET(new (await import("next/server")).NextRequest(request.url, { headers: request.headers }), { params: Promise.resolve({ id: payload.invoices[0].id }) });
        if (!pdf.ok) throw new WorkflowError("Le PDF de la facture n’a pas pu être préparé.", 503);
        attachments = [{ filename: `${payload.invoices[0].number.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`, content: Buffer.from(await pdf.arrayBuffer()) }];
      }
      deliveryUncertain = true;
      const sent = await delivery!.send({ recipient: payload.recipient, subject: payload.subject, message: payload.message, attachments, actionId: action.id });
      result = { ...sent, recipient: payload.recipient, completed_at: new Date().toISOString() };
    }
    executed = true;
    const completed = await admin.rpc("complete_chat_workflow_action", { p_action_id: id, p_actor_id: ctx.actorId, p_result: result });
    if (completed.error || !completed.data) {
      // Keep processing: an external side effect is confirmed and must never be reported as failed/retried blindly.
      console.error("[chat-workflow] Receipt persistence failed", { actionId: id, result });
      return { ...publicAction(action), status: "completed" as const, result, notice: "Action confirmée. Son historique n’a pas pu être actualisé ; conservez cette référence." };
    }
    await Promise.allSettled([logAudit({ userId: ctx.actorId, userEmail: ctx.actorEmail, companyId: ctx.companyId, dossierId: ctx.dossierId, action: action.kind === "invoice_draft" ? "UPDATE" : "SEND_INVOICE", entityType: "invoice", entityId: result.invoice_id ?? (isEmailPreview(action.payload) ? action.payload.invoices[0].id : action.id), entityLabel: action.kind, newValues: { workflow_action_id: id, ...result }, ...getRequestMeta(request) })]);
    return publicAction(completed.data as StoredAction);
  } catch (error) {
    if (error instanceof EmailDeliveryError && !error.uncertain) deliveryUncertain = false;
    if (deliveryUncertain && !executed) throw new WorkflowError("L’envoi n’a pas pu être confirmé. Ne renvoyez pas cet email ; vérifiez son état auprès du prestataire avant toute nouvelle tentative.", 503);
    if (!executed) await admin.from("chat_workflow_actions").update({ status: "pending", updated_at: new Date().toISOString() }).eq("id", id).eq("status", "processing");
    if (error instanceof EmailDeliveryError) throw new WorkflowError(error.message, error.status);
    throw error;
  }
}

async function paymentPreview(ctx: Context, input: Record<string, unknown>): Promise<PaymentPreview> {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 9999999999.99 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) throw new WorkflowError("Indiquez un montant positif en MAD avec deux décimales maximum.");
  const today = receivablesToday();
  const date = input.payment_date === undefined ? today : input.payment_date;
  const { isIsoDate } = await import("@/lib/chat-agent");
  if (!isIsoDate(date) || date > today) throw new WorkflowError("Indiquez une date de paiement réelle, aujourd’hui ou dans le passé.");
  const method = input.payment_method ?? null;
  if (method !== null && !(PAYMENT_METHODS as readonly unknown[]).includes(method)) throw new WorkflowError("Mode de paiement invalide.");
  const optionalText = (value: unknown, limit: number) => {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string" || value.length > limit) throw new WorkflowError("Référence ou note de règlement invalide.");
    return value.trim() || null;
  };
  const receivables = await getCustomerReceivables(ctx.dossierId);
  if (!("invoices" in receivables)) throw new WorkflowError(receivables.message, receivables.status === "forbidden" ? 403 : 503);
  let invoices = receivables.invoices;
  if (typeof input.invoice_id === "string" && input.invoice_id) invoices = invoices.filter(i => i.id === input.invoice_id);
  else {
    if (typeof input.client_name !== "string" || !input.client_name.trim()) throw new WorkflowError("Précisez le client ou la facture qui reçoit ce paiement.");
    const client = await resolveClient(ctx, input.client_name);
    invoices = invoices.filter(i => i.client_id === client.id && i.remaining > 0);
  }
  if (!invoices.length) throw new WorkflowError("Aucune facture émise avec un solde admissible ne correspond dans cet espace.", 409);
  if (invoices.length !== 1) throw new WorkflowError(`Plusieurs factures correspondent. Choisissez l’allocation avant de continuer : ${invoices.map(i => `${i.invoice_number} (${workflowMoney(i.remaining)} restant)`).join(", ")}.`, 409, "invoice_selection_required");
  const invoice = invoices[0];
  if (typeof input.invoice_id === "string" && typeof input.client_name === "string" && input.client_name.trim()) {
    const client = await resolveClient(ctx, input.client_name);
    if (invoice.client_id !== client.id) throw new WorkflowError("La facture choisie n’appartient pas au client indiqué. Vérifiez l’allocation.", 409);
  }
  if (amount > invoice.remaining) throw new WorkflowError("Le règlement dépasse le solde restant après paiements confirmés et avoirs liés.", 409);
  if (!invoice.client_id) throw new WorkflowError("Cette facture ne possède pas de client vérifiable.", 409);
  return { kind: "record_payment", invoice_id: invoice.id, invoice_number: invoice.invoice_number, client_id: invoice.client_id, client_name: invoice.clients?.name ?? "Client", amount, payment_date: date, payment_method: method as string | null, reference: optionalText(input.reference, 200), notes: optionalText(input.notes, 2000), received_before: invoice.received, credited: invoice.credited, remaining_before: invoice.remaining, remaining_after: Math.round((invoice.remaining - amount) * 100) / 100, invoice_total: invoice.total };
}
async function confirmPayment(ctx: Context, action: StoredAction, request: Request) {
  if (action.status === "completed") return publicAction(action);
  if (!["pending", "processing"].includes(action.status) || action.payload.kind !== "record_payment") throw new WorkflowError("Cet aperçu de règlement a été remplacé ou annulé.", 409);
  const result = await createAdminClient().rpc("confirm_chat_invoice_payment", { p_action_id: action.id, p_actor_id: ctx.actorId });
  if (result.error || !result.data) {
    const message = result.error?.message ?? "";
    if (message.includes("payment_balance_changed")) {
      const fresh = await paymentPreview(ctx, action.payload as unknown as Record<string, unknown>);
      return { ...await store(ctx, fresh), notice: "Le solde a changé. Vérifiez le nouvel aperçu avant de confirmer le règlement." };
    }
    if (message.includes("payment_period_locked")) throw new WorkflowError("La période de paiement est verrouillée. Aucun règlement enregistré.", 423);
    if (message.includes("payment_exceeds_invoice_balance")) throw new WorkflowError("Le règlement dépasse le solde restant. Aucun règlement enregistré.", 409);
    if (message.includes("payment_evidence_invalid") || message.includes("payment_credit_invalid")) throw new WorkflowError("Les règlements ou avoirs existants nécessitent une vérification. Aucun paiement enregistré.", 409);
    if (message.includes("payment_invoice_unavailable")) throw new WorkflowError("Cette facture n’est plus admissible au règlement. Retrouvez la facture avant de continuer.", 409);
    throw new WorkflowError("Le règlement n’a pas pu être confirmé. Vérifiez son statut puis réessayez cette même action ; ne préparez pas un second paiement.", 503);
  }
  const completed = publicAction(result.data as StoredAction);
  await Promise.allSettled([logAudit({ userId: ctx.actorId, userEmail: ctx.actorEmail, companyId: ctx.companyId, dossierId: ctx.dossierId, action: "CREATE", entityType: "invoice_payment", entityId: completed.result?.payment_id, entityLabel: action.payload.invoice_number, newValues: completed.result, ...getRequestMeta(request) })]);
  return completed;
}
