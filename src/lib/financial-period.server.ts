import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { calculateFinancialTotals, financialCents, reconcileFinancialSources, type FinancialRange } from "./financial-summary";

type Scope = { ownerId: string; companyId: string | null; dossierId: string | null };
type Movement = { id: string; date: string; description: string; type: string; amount: number | string; currency: string | null };
type Invoice = { id: string; invoice_number: string; issue_date: string; tax_amount: number | string | null; invoice_type: string; currency: string | null };
type Payment = { id: string; invoice_id: string; montant: number | string; date_paiement: string; transaction_id: string | null; invoices: { id: string; invoice_number: string; currency: string | null } };
export const FINANCIAL_DEFINITIONS = {
  entrees_enregistrees: "Entrées d’argent enregistrées : somme des mouvements income datés de la période. Peuvent comprendre des flux autres que les règlements de factures clients.",
  encaissements_clients_confirmes: "Règlements clients confirmés : somme des paiements encaissement confirmés, rattachés aux factures clients émises, selon date_paiement. Inclut les règlements saisis sans mouvement bancaire lié. Les avoirs ne sont pas de l’argent encaissé.",
  sorties_enregistrees: "Sorties d’argent enregistrées : somme en valeur absolue des mouvements expense datés de la période.",
  flux_net: "Flux net des mouvements enregistrés : entrées moins sorties. N’inclut pas en plus les règlements clients ; ce n’est pas un bénéfice comptable.",
  tva_sur_factures_de_la_periode: "TVA des factures émises moins TVA des avoirs clients finalisés, selon date d’émission. Ce n’est pas la TVA à déclarer.",
};
export const FINANCIAL_RECORD_KINDS = ["entrees_enregistrees", "encaissements_clients_confirmes", "sorties_enregistrees", "tva_sur_factures_de_la_periode"] as const;
export type FinancialRecordKind = typeof FINANCIAL_RECORD_KINDS[number];
export type FinancialRecord = { id: string; date: string; libelle: string; montant_mad: number; lien: string; invoice_id?: string; transaction_id?: string | null };

// Caller checks invoice/accounting read access; payment reads also use user RLS.
export async function loadFinancialPeriod(range: FinancialRange, scope: Scope) {
  if (!scope.companyId) throw new Error("Compte introuvable.");
  const admin = createAdminClient();
  let txQuery = admin.from("transactions").select("id,date,description,type,amount,currency").eq("user_id", scope.ownerId);
  txQuery = scope.dossierId ? txQuery.eq("dossier_id", scope.dossierId) : txQuery.is("dossier_id", null);
  if (range.du) txQuery = txQuery.gte("date", range.du);
  txQuery = txQuery.lte("date", range.donnees_jusqu_au).order("date").order("id");
  const transactions: Movement[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await txQuery.range(offset, offset + 499);
    if (error || !data) throw new Error("Les mouvements ne peuvent pas être chargés.");
    transactions.push(...data as Movement[]);
    if (data.length < 500) break;
  }
  let invQuery = admin.from("invoices").select("id,invoice_number,issue_date,tax_amount,invoice_type,currency").eq("user_id", scope.ownerId);
  invQuery = scope.dossierId ? invQuery.eq("dossier_id", scope.dossierId) : invQuery.is("dossier_id", null);
  if (range.du) invQuery = invQuery.gte("issue_date", range.du);
  invQuery = invQuery.lte("issue_date", range.donnees_jusqu_au).order("issue_date").order("id")
    .in("status", ["sent", "paid", "overdue", "partiellement_payee"]).in("invoice_type", ["facture", "avoir_client"]);
  const invoices: Invoice[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await invQuery.range(offset, offset + 499);
    if (error || !data) throw new Error("Les factures ne peuvent pas être chargées.");
    invoices.push(...data as Invoice[]);
    if (data.length < 500) break;
  }
  const db = await createClient();
  let paymentQuery = db.from("invoice_payments")
    .select("id,invoice_id,montant,date_paiement,transaction_id,invoices!inner(id,invoice_number,user_id,dossier_id,status,invoice_type,currency,issue_date)")
    .eq("allocation_status", "confirmed").eq("payment_type", "encaissement")
    .eq("invoices.user_id", scope.ownerId).eq("invoices.invoice_type", "facture")
    .in("invoices.status", ["sent", "paid", "overdue", "partiellement_payee"])
    .lte("invoices.issue_date", range.donnees_jusqu_au);
  paymentQuery = scope.dossierId
    ? paymentQuery.eq("dossier_id", scope.dossierId).eq("invoices.dossier_id", scope.dossierId)
    : paymentQuery.eq("company_id", scope.companyId).is("dossier_id", null).is("invoices.dossier_id", null);
  if (range.du) paymentQuery = paymentQuery.gte("date_paiement", range.du);
  paymentQuery = paymentQuery.lte("date_paiement", range.donnees_jusqu_au).order("date_paiement").order("id");
  const payments: Payment[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await paymentQuery.range(offset, offset + 499);
    if (error || !data) throw new Error("Les règlements clients ne peuvent pas être chargés. Aucun total de règlement ne peut être confirmé.");
    for (const row of data) {
      const invoice = Array.isArray(row.invoices) ? row.invoices[0] : row.invoices;
      if (!invoice || (invoice.currency ?? "MAD") !== "MAD") throw new Error("Les règlements en devises ou sans facture vérifiable ne peuvent pas être additionnés en MAD.");
      if (financialCents(row.montant) <= 0) throw new Error("Un règlement client contient un montant invalide.");
      payments.push({ ...row, transaction_id: row.transaction_id ?? null, invoices: invoice } as Payment);
    }
    if (data.length < 500) break;
  }
  const totals = calculateFinancialTotals(transactions, invoices, payments);
  const invoiceLink = (id: string) => `${scope.dossierId ? `/comptable-pro/dossiers/${scope.dossierId}` : ""}/factures/${encodeURIComponent(id)}`;
  const transactionLink = (id: string) => `${scope.dossierId ? `/comptable-pro/dossiers/${scope.dossierId}` : ""}/transactions?transaction_id=${encodeURIComponent(id)}`;
  const movementRecords = (type: string) => transactions.filter(t => t.type === type).map(t => ({ id: t.id, date: t.date, libelle: t.description, montant_mad: (type === "expense" ? Math.abs(financialCents(t.amount)) : financialCents(t.amount)) / 100, lien: transactionLink(t.id) }));
  const records: Record<FinancialRecordKind, FinancialRecord[]> = {
    entrees_enregistrees: movementRecords("income"),
    sorties_enregistrees: movementRecords("expense"),
    encaissements_clients_confirmes: payments.map(p => ({ id: p.id, invoice_id: p.invoice_id, transaction_id: p.transaction_id, date: p.date_paiement, libelle: `Règlement de ${p.invoices.invoice_number}`, montant_mad: financialCents(p.montant) / 100, lien: invoiceLink(p.invoice_id) })),
    tva_sur_factures_de_la_periode: invoices.map(i => ({ id: i.id, date: i.issue_date, libelle: i.invoice_number, montant_mad: financialCents(i.tax_amount ?? 0) / 100 * (i.invoice_type === "avoir_client" ? -1 : 1), lien: invoiceLink(i.id) })),
  };
  return {
    summary: { ...range, ...totals, nombre_mouvements: transactions.length, nombre_factures_et_avoirs: invoices.length, nombre_reglements_clients: payments.length, rapprochement: reconcileFinancialSources(transactions, payments, totals) },
    records,
  };
}
export function financialRecordPage(records: FinancialRecord[], offset = 0, limit = 20) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 20 || offset > Number.MAX_SAFE_INTEGER - 20) throw new Error("Pagination des justificatifs invalide.");
  const page = records.slice(offset, offset + limit);
  return { enregistrements: page, total_count: records.length, offset, next_offset: offset + page.length < records.length ? offset + page.length : null, truncated: offset > 0 || offset + page.length < records.length };
}
