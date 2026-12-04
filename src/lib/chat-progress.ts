import type { WorkflowAction } from "./chat-workflows";
export type ToolProgress = { id: string; tool: string; state: "running" | "completed" | "needs_input" | "failed"; label: string; detail?: string; summary?: string };
export type ToolOutcome = Omit<ToolProgress, "id" | "tool"> & { summary?: string };
export type TurnNoticeCode = "model_error" | "output_limit" | "step_limit" | "tool_failure" | "empty_response" | "connection_interrupted" | "history_save_failed" | "history_refresh_failed";
export type TurnNotice = { code: TurnNoticeCode; message: string; results: string[]; next_step: string; append_text?: string };
const RUNNING: Record<string, string> = {
  search_archive: "Recherche dans les archives…", get_transaction: "Vérification du mouvement et de ses liens…",
  update_archive_document: "Mise à jour du document…", update_transaction_metadata: "Mise à jour du mouvement…", prepare_business_export: "Préparation de l’export…",
  create_manza_payment_link: "Préparation du lien de paiement Manza…", get_manza_payment_status: "Vérification du paiement Manza…",
  get_youcan_sales: "Calcul des ventes YouCan…", list_youcan_orders: "Recherche des commandes YouCan…",
  find_clients: "Recherche du client…", list_invoices: "Recherche de la facture…", list_transactions: "Recherche des mouvements…",
  get_customer_receivables: "Calcul des soldes clients…", get_financial_summary: "Calcul des montants de la période…", get_financial_records: "Vérification des justificatifs…", get_company_profile: "Consultation des informations de l’entreprise…",
  create_client: "Enregistrement du client…", update_client: "Mise à jour du client…", create_invoice: "Création et émission de la facture…", create_invoice_draft: "Préparation de l’aperçu de facture…", resume_invoice_creation: "Vérification de la création précédente…",
  prepare_invoice_email: "Préparation de l’email de facture…", prepare_payment_reminder: "Préparation de la relance…", prepare_invoice_payment: "Vérification du règlement et de son allocation…", prepare_invoice_correction: "Vérification de la correction et des avoirs…",
};
export function toolProgressLabel(tool: string, input?: Record<string, unknown>) {
  return tool === "get_financial_summary" && input?.comparison ? "Comparaison des périodes…" : RUNNING[tool] ?? "Traitement de la demande…";
}
function inline(value: unknown) { return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 200).replace(/[\\`*_{}\[\]()<>#!|]/g, "\\$&"); }
function safeDetail(value: unknown) {
  const text = typeof value === "string" ? value.slice(0, 600) : "Cette étape n’a pas pu être terminée.";
  return /supabase|api.?key|postgres|fetch failed|syntax error|stack trace|failed to|permission denied|invalid jwt|\b(?:migration|schema|rpc|constraint|column)\b|invoice_payments|chat_workflow_actions/i.test(text) ? "Cette étape est momentanément indisponible. Les résultats déjà obtenus sont conservés." : text;
}
export function toolOutcome(tool: string, result: any): ToolOutcome {
  if (!result || typeof result !== "object") return { state: "failed", label: "Résultat non confirmé", detail: "Cette étape n’a pas retourné de résultat vérifiable." };
  const status = result?.statut ?? result?.status;
  if (["unavailable", "forbidden", "error"].includes(status) || result?.erreur || result?.error) return { state: "failed", label: status === "forbidden" ? "Accès refusé pour cette étape" : "Étape non terminée", detail: safeDetail(result.erreur ?? result.error ?? result.message) };
  if(tool === "create_manza_payment_link" && result?.link?.url) return { state:"completed",label:"Lien de paiement disponible",summary:"Lien de paiement Manza disponible. Aucun email envoyé et aucun règlement ajouté à Mohasib." };
  if(status === "export_ready" && result.lien_telechargement) return {state:"completed",label:"Export disponible au téléchargement",summary:`Export ${inline(result.format)} disponible au téléchargement (${inline(result.nombre_lignes)} lignes au moment de la préparation).${/^\/api\/chat\/business-export\?[a-zA-Z0-9_%=&-]+$/.test(result.lien_telechargement) ? ` [Télécharger le fichier](${result.lien_telechargement})` : ""}`};
  if(status === "metadata_updated") return {state:"completed",label:"Modification enregistrée",summary:result.document ? "Métadonnées du document mises à jour." : "Libellé ou catégorie du mouvement mis à jour."};
  const action = result?.action as WorkflowAction | undefined;
  if (action?.status === "completed") {
    if (action.payload?.kind === "invoice_draft" && action.result?.invoice_id) return { state: "completed", label: action.result.issued ? "Facture émise" : "Brouillon enregistré", summary: `${action.result.issued ? "Facture" : "Brouillon"} ${inline(action.result.number)} ${action.result.issued ? "émise ; PDF disponible" : "enregistré"}.` };
    return { state: "completed", label: "Résultat retrouvé", summary: "Le résultat de l’action précédente est disponible dans sa carte." };
  }
  if (action?.status === "cancelled") return { state: "needs_input", label: "Proposition annulée ou remplacée" };
  if (action?.status === "processing") return { state: "needs_input", label: "Résultat à vérifier", summary: "L’action en cours reste à vérifier depuis sa carte existante ; ne préparez pas de doublon." };
  if (action?.payload?.kind === "invoice_draft" && action.payload.issue_on_create) return { state: "needs_input", label: "Création de facture à reprendre", detail: safeDetail(action.notice), summary: "La création de facture reste à vérifier ou à terminer depuis sa carte existante." };
  if (action?.status === "pending") {
    const label = action.payload?.kind === "record_payment" ? "Règlement prêt à confirmer" : action.payload?.kind === "invoice_correction" ? "Correction prête à vérifier" : action.payload?.kind === "invoice_draft" ? "Aperçu de facture prêt" : "Email prêt à vérifier";
    return { state: "completed", label, summary: `${label}. ${action.payload?.kind === "record_payment" ? "Aucun paiement enregistré." : action.payload?.kind === "invoice_correction" ? "Aucune correction appliquée." : action.payload?.kind === "invoice_draft" ? "Aucune facture enregistrée." : "Aucun email envoyé."}` };
  }
  if (["client_created", "client_updated", "client_ready"].includes(status) && result?.client) {
    const verb = status === "client_created" ? "enregistré" : status === "client_updated" ? "mis à jour" : "retrouvé";
    return { state: "completed", label: `Client ${verb}`, summary: `Client ${inline(result.client.name)} ${verb}.` };
  }
  if (["youcan_not_connected", "client_details_required", "client_not_found", "existing_client_conflict", "ambiguous_client", "correction_details_required", "correction_clarification_required", "invoice_creation_incomplete"].includes(status)) return { state: "needs_input", label: "Précisions nécessaires", detail: safeDetail(result.message) };
  return { state: "completed", label: tool === "get_financial_summary" ? "Calcul terminé" : tool === "get_customer_receivables" ? "Soldes calculés" : "Consultation terminée" };
}
export function turnNotice(code: TurnNoticeCode, outcomes: ToolOutcome[] = []): TurnNotice {
  const copy: Record<TurnNoticeCode, [string, string]> = {
    model_error: ["La réponse a été interrompue avant d’être terminée.", "Reprenez la conversation. Vérifiez les cartes existantes avant de demander une nouvelle création ou un nouvel envoi."],
    connection_interrupted: ["La connexion a été interrompue ; la réponse peut être incomplète.", "Rouvrez cette conversation pour vérifier le résultat des actions en cours avant de les relancer."],
    output_limit: ["La réponse a atteint sa limite de longueur et peut être incomplète.", "Demandez « continue » pour obtenir la suite. Les actions déjà réalisées ne doivent pas être recréées."],
    step_limit: ["La demande n’a pas pu être terminée en une seule réponse.", "Reprenez l’étape restante dans un nouveau message, en conservant les cartes déjà préparées."],
    tool_failure: ["Une étape n’a pas pu être terminée.", "Vérifiez la précision demandée ou réessayez cette étape. Les résultats déjà obtenus restent disponibles."],
    empty_response: ["Aucune réponse complète n’a pu être rédigée.", "Vous pouvez reprendre votre demande ; vérifiez d’abord les résultats disponibles ci-dessous."],
    history_refresh_failed: ["La réponse est enregistrée, mais la liste des conversations n’a pas pu être actualisée.", "Vous pouvez retrouver les messages en rouvrant cette conversation."],
    history_save_failed: ["Cette réponse n’a pas pu être enregistrée dans l’historique.", "Conservez les informations utiles de cette réponse. Les opérations déjà confirmées ne sont pas annulées."],
  };
  const [message, next_step] = copy[code];
  const results = [...new Set(outcomes.map(o => o.summary).filter((s): s is string => Boolean(s)))].slice(-6);
  if (code === "tool_failure") {
    for (const o of outcomes.filter(o => o.state === "failed").slice(-2)) results.push(inline(o.detail ?? o.label));
  }
  return { code, message, results, next_step };
}
export function formatTurnNotice(notice: TurnNotice, previous = "") {
  // Truncation must not hide the status inside an unfinished code block.
  let fence: string | null = null;
  for (const line of previous.split("\n")) {
    const match = line.match(/^\s*(`{3,}|~{3,})/);
    if (match) { if (!fence) fence = match[1]; else if (match[1][0] === fence[0] && match[1].length >= fence.length) fence = null; }
  }
  const prefix = `${fence ? `\n${fence}` : ""}${previous.trim() ? "\n\n---\n\n" : ""}`;
  return `${prefix}**${notice.message}**${notice.results.length ? `\n\nRésultats disponibles :\n${notice.results.map(s => `- ${s}`).join("\n")}` : ""}\n\n${notice.next_step}`;
}
export type ChatStreamEvent = { text?: string; conversation_id?: string; action?: WorkflowAction; progress?: ToolProgress; notice?: TurnNotice; error?: string; done?: boolean };
export function createChatStreamDecoder() {
  let buffer = "";
  const decode = (value: string): ChatStreamEvent | null => {
    const data = value.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
    if (!data) return null;
    if (data === "[DONE]") return { done: true };
    const parsed = JSON.parse(data);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Réponse interrompue : un événement est illisible.");
    return parsed;
  };
  return { *push(chunk: string, final = false): Generator<ChatStreamEvent> {
    buffer += chunk;
    // Normalize complete CRLF pairs only, including pairs split across chunks.
    buffer = buffer.replace(/\r\n/g, "\n");
    const frames = buffer.split("\n\n"); buffer = frames.pop() ?? "";
    if (final && buffer.trim()) { frames.push(buffer); buffer = ""; }
    for (const frame of frames) { const event = decode(frame); if (event) yield event; }
  } };
}

export function preserveInterruptedReply(existing: string, buffered: string, noticeAlreadyReceived: boolean, outcomes: ToolOutcome[]) {
  const partial = existing + buffered;
  return noticeAlreadyReceived ? partial : partial + formatTurnNotice(turnNotice("connection_interrupted", outcomes), partial);
}
