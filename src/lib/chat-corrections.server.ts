import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCustomerReceivables } from "@/lib/customer-receivables.server";
import { receivablesToday } from "@/lib/customer-receivables";
import { requirePlanFeature } from "@/lib/api-plan";
import { can } from "@/lib/rbac";
import { bookAvoirClient } from "@/lib/accounting-engine";
import { getNextInvoiceDocumentNumber } from "@/lib/document-numbers";
import { calculateInvoiceCorrection } from "./invoice-correction";
import { isIsoDate } from "./chat-agent";
import { validateWorkflowDates, type CorrectionPreview, type WorkflowAction } from "./chat-workflows";
import type { ConversationScope } from "./conversation-context.server";

export async function inspectCorrection(input: Record<string, unknown>, scope: ConversationScope): Promise<{ payload?: CorrectionPreview; details?: Record<string, unknown> }> {
  if (typeof input.invoice_id !== "string" || !input.invoice_id) throw new Error("Choisissez la facture exacte à corriger.");
  let query = createAdminClient().from("invoices").select("*,clients(name)").eq("id", input.invoice_id).eq("user_id", scope.ownerId).eq("invoice_type", "facture");
  query = scope.dossierId ? query.eq("dossier_id", scope.dossierId) : query.is("dossier_id", null);
  const { data: invoice, error } = await query.maybeSingle();
  if (error || !invoice || !["draft", "sent", "paid", "overdue", "partiellement_payee"].includes(invoice.status)) throw new Error("Facture de référence introuvable ou non admissible dans cet espace.");
  const draft = invoice.status === "draft";
  const receivables = await getCustomerReceivables(scope.dossierId);
  if (!("invoices" in receivables)) throw new Error(receivables.message);
  const balance = receivables.invoices.find(i => i.id === invoice.id);
  if (!draft && !balance) throw new Error("Les règlements et avoirs de cette facture ne peuvent pas être vérifiés.");
  const client = Array.isArray(invoice.clients) ? invoice.clients[0] : invoice.clients;
  const base = scope.dossierId ? `/comptable-pro/dossiers/${scope.dossierId}/factures` : "/factures";
  const details = { lien: `${base}/${invoice.id}`, lien_editeur_avoir: `${base}/avoirs/nouveau`, id: invoice.id, numero: invoice.invoice_number, statut: invoice.status, client: client?.name, items: Array.isArray(invoice.items) ? invoice.items.slice(0, 30) : [], items_truncated: Array.isArray(invoice.items) && invoice.items.length > 30, avoirs: (balance?.credit_note_ids ?? []).map(id => ({ id, lien: `${base}/${id}` })), tax_rate: invoice.tax_rate, total: invoice.total, encaissements_confirmes: balance?.received ?? 0, avoirs_lies: balance?.credited ?? 0, solde_restant: balance?.remaining ?? invoice.total };
  if (input.quantity === undefined && input.items === undefined && input.cancel !== true && input.tax_rate === undefined && input.due_date === undefined) return { details: { statut: "correction_details_required", facture: details, message: "Précisez l’erreur et la correction souhaitée. Aucune facture modifiée." } };
  if (!draft && Number(balance?.credited ?? 0) > 0) return { details: { statut: "correction_clarification_required", facture: details, message: "Des avoirs sont déjà liés à cette facture. Vérifiez leur objet avant d’ajouter une correction, afin de ne pas créditer deux fois la même erreur. Utilisez l’éditeur d’avoirs pour une correction supplémentaire explicitement vérifiée." } };
  if (!draft && input.due_date !== undefined && input.due_date !== invoice.due_date) return { details: { statut: "correction_clarification_required", facture: details, message: "L’échéance d’une facture émise ne peut pas être réécrite par un avoir. Précisez la correction financière souhaitée ou traitez les nouvelles conditions séparément." } };
  let calculated: ReturnType<typeof calculateInvoiceCorrection>;
  try { calculated = calculateInvoiceCorrection(invoice, input); }
  catch (error) {
    return { details: { statut: "correction_clarification_required", facture: details, message: error instanceof Error ? error.message : "Précisez la correction souhaitée." } };
  }
  if (calculated.mode === "credit_note") {
    await requireCorrectionIssuance(scope);
    if (Number(invoice.tax_rate) === 0 && !invoice.vat_treatment) throw new Error("Le traitement de TVA à 0 % doit être vérifié dans l’éditeur avant d’émettre un avoir.");
  }
  const today = receivablesToday();
  const due = draft ? (input.due_date ?? invoice.due_date) : invoice.due_date;
  if (due !== null) { if (!isIsoDate(due)) throw new Error("Échéance de correction invalide."); validateWorkflowDates(invoice.issue_date, due); }
  const reason = typeof input.reason === "string" && input.reason.trim() ? input.reason.trim() : "Erreur de facturation";
  if (reason.length > 500) throw new Error("Le motif de correction est trop long.");
  if (!invoice.client_id || !invoice.updated_at) throw new Error("La version et le client de cette facture doivent être vérifiés dans sa fiche.");
  const amounts = calculated.credit ?? calculated.corrected;
  const received = balance?.received ?? 0, credited = balance?.credited ?? 0;
  const credit = calculated.credit?.total ?? 0;
  return { payload: { kind: "invoice_correction", mode: calculated.mode, invoice_id: invoice.id, invoice_number: invoice.invoice_number, client_id: invoice.client_id, client_name: client?.name ?? "Client", source_updated_at: invoice.updated_at, source_status: invoice.status, reason, issue_date: calculated.mode === "credit_note" ? today : invoice.issue_date, due_date: due as string | null, vat_treatment: invoice.vat_treatment ?? null, original_total: Number(invoice.total), corrected_total: calculated.corrected.total, corrected_items: calculated.corrected.items, ...amounts, tax_rate: Number(input.tax_rate ?? invoice.tax_rate), received, credited_before: credited, remaining_before: balance?.remaining ?? Number(invoice.total), remaining_after: calculated.mode === "draft_update" ? calculated.corrected.total : Math.max(0, Math.round((Number(invoice.total) - credited - credit - received) * 100) / 100), excess_payment: Math.max(0, Math.round((received + credited + credit - Number(invoice.total)) * 100) / 100) } };
}
export async function requireCorrectionIssuance(scope: ConversationScope) {
  if (!await can({ userId: scope.actorId, companyId: scope.companyId, dossierId: scope.dossierId, scope: scope.dossierId ? "comptable_pro" : "business" }, "accounting", "create")) throw Object.assign(new Error("Vous n’avez pas la permission d’émettre et comptabiliser l’avoir."), { status: 403 });
  const plan = await requirePlanFeature("avoirs");
  if (plan.response) throw Object.assign(new Error("Votre forfait ne permet pas l’émission d’avoirs."), { status: 403 });
}
export async function commitCorrection(action: WorkflowAction & { payload: CorrectionPreview }, scope: ConversationScope) {
  const admin = createAdminClient();
  if (action.status === "completed") return action;
  if (action.status !== "pending" && action.status !== "processing") throw new Error("Cette proposition de correction a été remplacée ou annulée.");
  const p = action.payload;
  if (p.mode === "credit_note") await requireCorrectionIssuance(scope);
  const call = async (number: string | null, entries: unknown) => {
    const result = await admin.rpc("confirm_chat_invoice_correction", { p_action_id: action.id, p_actor_id: scope.actorId, p_credit_number: number, p_entries: entries });
    if (result.error || !result.data) throw new Error(result.error?.message ?? "Correction non confirmée. Réessayez cette même action pour vérifier son résultat.");
    return result.data as WorkflowAction;
  };
  if (p.mode === "draft_update") return call(null, null);
  const settingsQuery = scope.dossierId ? admin.from("dossiers").select("accounting_settings").eq("id", scope.dossierId).eq("fiduciaire_user_id", scope.ownerId) : admin.from("companies").select("accounting_settings").eq("id", scope.companyId).eq("user_id", scope.ownerId);
  const settings = await settingsQuery.maybeSingle();
  if (settings.error || !settings.data) throw new Error("Les paramètres comptables sont indisponibles.");
  for (let attempt = 0; attempt < 3; attempt++) {
    const number = await getNextInvoiceDocumentNumber(admin, { prefix: "AV", userId: scope.ownerId, dossierId: scope.dossierId });
    let completed: WorkflowAction | undefined;
    try {
      await bookAvoirClient({ rpc: async (_name: string, args: { p_entries: unknown }) => {
        try { completed = await call(number, args.p_entries); return { error: null }; }
        catch (error) { return { error: { message: error instanceof Error ? error.message : "Correction non confirmée" } }; }
      } }, { id: action.id, invoice_number: number, issue_date: p.issue_date, total: p.total, subtotal: p.subtotal, tax_amount: p.tax_amount, items: p.items, clients: { name: p.client_name } }, scope.dossierId ? null : scope.companyId, scope.dossierId, settings.data.accounting_settings, { finalizeDraftCreditNote: true });
      if (!completed) throw new Error("Correction non confirmée. Vérifiez cette même action.");
      return completed;
    } catch (error) {
      if (attempt < 2 && error instanceof Error && /duplicate key|23505/.test(error.message)) continue;
      throw error;
    }
  }
  throw new Error("La numérotation de l’avoir est indisponible.");
}
