import "server-only";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/rbac";
import { contextFromAction, type ConversationContext } from "./conversation-context";
import type { WorkflowAction } from "./chat-workflows";
export type ConversationScope = { actorId: string; ownerId: string; companyId: string; dossierId: string | null; conversationId: string; turnAt: string };
function key(scope: ConversationScope) {
  return createHash("sha256").update(JSON.stringify([scope.actorId, scope.ownerId, scope.companyId, scope.dossierId, scope.conversationId])).digest("hex");
}
function scoped(query: any, scope: ConversationScope) {
  query = query.eq("actor_id", scope.actorId).eq("owner_id", scope.ownerId).eq("company_id", scope.companyId).eq("conversation_id", scope.conversationId);
  return scope.dossierId ? query.eq("dossier_id", scope.dossierId) : query.is("dossier_id", null);
}
export async function loadConversationContext(scope: ConversationScope, actions: WorkflowAction[]) {
  const admin = createAdminClient();
  let state: ConversationContext = {};
  let persisted = false, updatedAt = "";
  const row = await scoped(admin.from("chat_conversation_context").select("state,updated_at").eq("scope_key", key(scope)), scope).maybeSingle();
  if (!row.error) {
    persisted = true;
    if (row.data?.state && typeof row.data.state === "object") { state = row.data.state; updatedAt = row.data.updated_at; }
  }
  // Older conversations can bootstrap from their durable workflow snapshots.
  // Actions performed through cards after the last turn also update the focus.
  const latest = actions.filter(a => a.status !== "cancelled" && (!updatedAt || a.updated_at > updatedAt)).sort((a, b) => a.updated_at.localeCompare(b.updated_at)).at(-1);
  if (latest) state = { ...state, ...contextFromAction(latest) };
  const permission = { userId: scope.actorId, companyId: scope.companyId, dossierId: scope.dossierId, scope: scope.dossierId ? "comptable_pro" as const : "business" as const };
  const [invoiceRead, accountingRead] = await Promise.all([can(permission, "invoice", "read"), can(permission, "accounting", "read")]);
  if (!invoiceRead) return { state: {} as ConversationContext, persisted };
  if (!accountingRead) { state.financial_period = null; if (state.task?.kind === "financial_analysis") state.task = null; }
  const db = await createClient();
  if (state.active_client) {
    let query = db.from("clients").select("id,name").eq("id", state.active_client.id).eq("user_id", scope.ownerId);
    query = scope.dossierId ? query.eq("dossier_id", scope.dossierId) : query.is("dossier_id", null);
    const client = await query.maybeSingle();
    state.active_client = !client.error && client.data ? { id: client.data.id, name: client.data.name } : null;
  }
  if (state.active_invoice) {
    let query = db.from("invoices").select("id,invoice_number,client_id,status,items,tax_rate,due_date,currency,invoice_type,discount_amount,discount_type,discount_mode,discount_value,vat_treatment,clients(name)").eq("id", state.active_invoice.id).eq("user_id", scope.ownerId);
    query = scope.dossierId ? query.eq("dossier_id", scope.dossierId) : query.is("dossier_id", null);
    const invoice = await query.maybeSingle();
    state.active_invoice = !invoice.error && invoice.data ? { id: invoice.data.id, number: invoice.data.invoice_number, client_id: invoice.data.client_id, status: invoice.data.status } : null;
    const data = invoice.data;
    if (data && !invoice.error && state.invoice_template?.source_action_id && state.active_action?.kind === "invoice_correction" && state.active_action.status === "completed") {
      // Retain the reviewed corrected service quantities, not the immutable original lines.
    } else if (data && !invoice.error && data.invoice_type === "facture" && data.status !== "cancelled" && (data.currency ?? "MAD") === "MAD" && Array.isArray(data.items)) {
      const client = Array.isArray(data.clients) ? data.clients[0] : data.clients;
      state.invoice_template = { source_invoice_id: data.id, client_id: data.client_id, client_name: client?.name ?? state.active_client?.name ?? "", items: data.items.map((line: any) => ({ description: line.description, quantity: line.quantity, unit_price: line.unit_price, tva_rate: Number(line.tva_rate ?? data.tax_rate) })), tax_rate: Number(data.tax_rate), due_date: data.due_date, discount_type: data.discount_type, discount_mode: data.discount_mode, discount_value: data.discount_value, vat_treatment: data.vat_treatment };
    } else state.invoice_template = null;
  }
  if (state.invoice_template?.source_action_id) {
    const source = await scoped(admin.from("chat_workflow_actions").select("*").eq("id", state.invoice_template.source_action_id), scope).maybeSingle();
    state.invoice_template = !source.error && (source.data?.payload?.kind === "invoice_draft" || (source.data?.payload?.kind === "invoice_correction" && source.data.status === "completed")) && source.data.status !== "cancelled" ? contextFromAction(source.data as WorkflowAction).invoice_template : null;
  } else if (state.invoice_template?.source_invoice_id !== state.active_invoice?.id) state.invoice_template = null;
  // Candidate lists are hints to re-query, never durable proof that an old
  // selection still identifies a unique current record.
  if (state.task?.needs_clarification) state.task = { kind: state.task.kind, needs_clarification: true };
  return { state, persisted };
}
export async function rememberConversationContext(scope: ConversationScope, patch: ConversationContext) {
  const result = await createAdminClient().rpc("remember_chat_context", {
    p_scope_key: key(scope), p_conversation_id: scope.conversationId, p_actor_id: scope.actorId,
    p_owner_id: scope.ownerId, p_company_id: scope.companyId, p_dossier_id: scope.dossierId,
    p_patch: patch, p_turn_at: scope.turnAt,
  });
  return !result.error;
}
