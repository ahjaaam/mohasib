import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isIsoDate, matchAgentClient } from "./chat-agent";

type Scope = { ownerId: string; dossierId: string | null };
const STATUSES = ["draft", "sent", "paid", "overdue", "partiellement_payee", "cancelled", "all"];
function text(value: unknown, label: string) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !value.trim() || value.trim().length > 200) throw new Error(`${label} invalide.`);
  return value.trim();
}
function integer(value: unknown, fallback: number, minimum: number) {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > Number.MAX_SAFE_INTEGER - 21) throw new Error("Pagination invalide.");
  return value;
}
// Parameters are sent as column filters, never interpolated into PostgREST .or().
// User-supplied LIKE wildcards must match literally.
function literalPattern(value: string) { return value.replace(/[\\%_]/g, "\\$&"); }

export async function searchInvoices(input: Record<string, unknown>, scope: Scope) {
  const status = input.status ?? "all";
  if (typeof status !== "string" || !STATUSES.includes(status)) throw new Error("Statut de facture invalide.");
  const clientName = text(input.client_name, "Nom du client");
  const number = text(input.invoice_number, "Numéro de facture");
  const contains = text(input.number_contains, "Recherche de numéro");
  if (number && contains) throw new Error("Choisissez un numéro exact ou une recherche partielle, pas les deux.");
  for (const field of ["date_from", "date_to"] as const) {
    if (input[field] !== undefined && !isIsoDate(input[field])) throw new Error("Indiquez des dates réelles au format YYYY-MM-DD.");
  }
  const from = input.date_from as string | undefined, to = input.date_to as string | undefined;
  if (from && to && from > to) throw new Error("La date de début doit précéder ou égaler la date de fin.");
  if (input.select_latest !== undefined && typeof input.select_latest !== "boolean") throw new Error("Sélection de facture invalide.");
  const limit = input.select_latest ? 1 : Math.min(integer(input.limit, 10, 1), 20), offset = integer(input.offset, 0, 0);
  const admin = createAdminClient();
  let clientId: string | undefined;
  if (clientName) {
    const clients: Array<{ id: string; name: string }> = [];
    for (let start = 0; ; start += 500) {
      let query = admin.from("clients").select("id,name").eq("user_id", scope.ownerId).order("id").range(start, start + 499);
      query = scope.dossierId ? query.eq("dossier_id", scope.dossierId) : query.is("dossier_id", null);
      const { data, error } = await query;
      if (error || !data) throw new Error("Les clients ne peuvent pas être chargés.");
      clients.push(...data);
      if (data.length < 500) break;
    }
    const match = matchAgentClient(clientName, clients);
    if (match.status === "ambiguous") return { statut: "ambiguous_client", clients: match.clients, message: "Plusieurs clients correspondent. Demandez lequel choisir avant de préparer un email." };
    if (match.status === "not_found") return { statut: "client_not_found", factures: [], message: "Aucun client correspondant dans cet espace. Précisez son nom." };
    clientId = match.client.id;
  }
  let query = admin.from("invoices")
    .select("id,invoice_number,client_id,issue_date,due_date,total,currency,status,invoice_type,email_sent_at,email_sent_count,clients(name)")
    .eq("user_id", scope.ownerId).eq("invoice_type", "facture")
    .order("issue_date", { ascending: false }).order("id", { ascending: false });
  query = scope.dossierId ? query.eq("dossier_id", scope.dossierId) : query.is("dossier_id", null);
  if (clientId) query = query.eq("client_id", clientId);
  if (number) query = query.ilike("invoice_number", literalPattern(number));
  if (contains) query = query.ilike("invoice_number", `%${literalPattern(contains)}%`);
  if (status !== "all") query = query.eq("status", status);
  if (from) query = query.gte("issue_date", from);
  if (to) query = query.lte("issue_date", to);
  // One extra record proves whether another page exists without a separate count.
  const { data, error } = await query.range(offset, offset + limit);
  if (error || !data) throw new Error("Les factures ne peuvent pas être chargées.");
  const more = data.length > limit;
  const factures = data.slice(0, limit).map(invoice => {
    const client = Array.isArray(invoice.clients) ? invoice.clients[0] : invoice.clients;
    return {
      id: invoice.id, numero: invoice.invoice_number, client_id: invoice.client_id, client: client?.name ?? null,
      date_emission: invoice.issue_date, date_echeance: invoice.due_date, total_ttc: Number(invoice.total), devise: invoice.currency ?? "MAD", statut: invoice.status,
      email_envoye_le: invoice.email_sent_at ?? null, nombre_envois_email: invoice.email_sent_count ?? 0,
      lien: scope.dossierId ? `/comptable-pro/dossiers/${scope.dossierId}/factures/${invoice.id}` : `/factures/${invoice.id}`,
      lien_pdf: `/api/invoices/${invoice.id}/pdf?preview=1`,
    };
  });
  return {
    statut: factures.length ? "ok" : "empty", factures, displayed_count: factures.length, offset, next_offset: more ? offset + factures.length : null,
    truncated: offset > 0 || more, selection: input.select_latest && offset === 0 ? "latest" : null,
    filtres: { client_name: clientName ?? null, invoice_number: number ?? null, number_contains: contains ?? null, status, date_from: from ?? null, date_to: to ?? null },
    instruction: "Les résultats sont des factures, pas des soldes restant dus. Utilisez leur id exact pour prepare_invoice_email. Plusieurs résultats ne désignent pas une facture unique : demandez une précision sauf sélection explicite (la plus récente, numéro précis, etc.). Si la page est tronquée, utilisez next_offset pour poursuivre. Le statut technique sent signifie émise, pas une preuve d’envoi email.",
  };
}
