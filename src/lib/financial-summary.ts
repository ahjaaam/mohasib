import { isIsoDate } from "./chat-agent";

export type FinancialRange = {
  du: string | null;
  au: string;
  donnees_jusqu_au: string;
  periode_incomplete: boolean;
};
export const FINANCIAL_METRICS = ["entrees_enregistrees", "encaissements_clients_confirmes", "sorties_enregistrees", "flux_net", "tva_sur_factures_de_la_periode"] as const;
export type FinancialTotals = Record<typeof FINANCIAL_METRICS[number], number>;

function range(from: unknown, to: unknown, today: string): FinancialRange {
  if ((from !== null && !isIsoDate(from)) || !isIsoDate(to)) throw new Error("Indiquez des dates réelles au format YYYY-MM-DD.");
  if (from !== null && from > to) throw new Error("La date de début doit précéder ou égaler la date de fin.");
  if (from !== null && from > today) throw new Error("Une période entièrement future ne contient pas d’activité réalisée. Choisissez une période passée ou en cours.");
  return { du: from as string | null, au: to, donnees_jusqu_au: to > today ? today : to, periode_incomplete: to > today };
}

// Calendar dates are inclusive. Today is supplied by the caller in Casablanca.
export function resolveFinancialPeriods(input: Record<string, unknown>, today: string) {
  if (!isIsoDate(today)) throw new Error("Date de référence invalide.");
  const period = input.period ?? (input.date_from !== undefined || input.date_to !== undefined ? "custom" : "month");
  if (!["month", "year", "all", "custom"].includes(String(period))) throw new Error("Période invalide. Utilisez month, year, all ou custom.");
  if (period !== "custom" && (input.date_from !== undefined || input.date_to !== undefined)) throw new Error("Utilisez custom pour demander des dates précises.");
  const primary = period === "custom"
    ? range(input.date_from, input.date_to, today)
    : range(period === "month" ? `${today.slice(0, 7)}-01` : period === "year" ? `${today.slice(0, 4)}-01-01` : null, today, today);
  // Custom ranges always require both boundaries, never an implicit all-time start.
  if (period === "custom" && primary.du === null) throw new Error("Précisez le début et la fin de la période personnalisée.");
  let comparison: FinancialRange | null = null;
  if (input.comparison !== undefined) {
    if (!input.comparison || typeof input.comparison !== "object" || Array.isArray(input.comparison)) throw new Error("Précisez les deux dates de la période de comparaison.");
    const other = input.comparison as Record<string, unknown>;
    comparison = range(other.date_from, other.date_to, today);
    if (comparison.du === null) throw new Error("Précisez le début de la période de comparaison.");
  }
  return { period, primary, comparison };
}

export function financialCents(value: unknown) {
  if ((typeof value !== "number" && typeof value !== "string") || String(value).trim() === "" || !Number.isFinite(Number(value))) throw new Error("Un montant enregistré est invalide ; le résumé ne peut pas être calculé.");
  const amount = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(amount)) throw new Error("Un montant dépasse la précision de calcul autorisée.");
  return amount;
}
function sum(values: number[]) {
  const total = values.reduce((a, b) => a + b, 0);
  if (!Number.isSafeInteger(total)) throw new Error("Le total dépasse la précision de calcul autorisée.");
  return total;
}
export function calculateFinancialTotals(transactions: Array<{ type: string; amount: unknown; currency?: string | null }>, invoices: Array<{ tax_amount: unknown; invoice_type: string; currency: string | null }>, payments: Array<{ montant: unknown }> = []): FinancialTotals {
  if (transactions.some(t => ["income", "expense"].includes(t.type) && (t.currency ?? "MAD") !== "MAD")) throw new Error("Les mouvements en devises ne peuvent pas être additionnés aux montants en MAD.");
  if (invoices.some(invoice => (invoice.currency ?? "MAD") !== "MAD")) throw new Error("Les factures en devises ne peuvent pas être additionnées aux montants en MAD.");
  const income = sum(transactions.filter(t => t.type === "income").map(t => financialCents(t.amount)));
  const expenses = sum(transactions.filter(t => t.type === "expense").map(t => Math.abs(financialCents(t.amount))));
  const vat = sum(invoices.map(invoice => financialCents(invoice.tax_amount ?? 0) * (invoice.invoice_type === "avoir_client" ? -1 : 1)));
  return { entrees_enregistrees: income / 100, encaissements_clients_confirmes: sum(payments.map(p => financialCents(p.montant))) / 100, sorties_enregistrees: expenses / 100, flux_net: sum([income, -expenses]) / 100, tva_sur_factures_de_la_periode: vat / 100 };
}

export function compareFinancialTotals(primary: FinancialTotals, comparison: FinancialTotals) {
  return Object.fromEntries(FINANCIAL_METRICS.map(metric => {
    const current = financialCents(primary[metric]), previous = financialCents(comparison[metric]);
    const delta = sum([current, -previous]);
    return [metric, { ecart_mad: delta / 100, variation_pourcent: previous > 0 ? Math.round(delta / previous * 10000) / 100 : null, motif_pourcentage_indisponible: previous === 0 ? "base_nulle" : previous < 0 ? "base_negative" : null }];
  }));
}

// These are overlapping measures, never two components of an additive total.
export function reconcileFinancialSources(transactions: Array<{ id: string; type: string }>, payments: Array<{ montant: unknown; transaction_id: string | null }>, totals: FinancialTotals) {
  const incomingIds = new Set(transactions.filter(t => t.type === "income").map(t => t.id));
  const linked = (p: typeof payments[number]) => p.transaction_id !== null && incomingIds.has(p.transaction_id);
  return {
    ecart_entrees_moins_encaissements_clients: sum([financialCents(totals.entrees_enregistrees), -financialCents(totals.encaissements_clients_confirmes)]) / 100,
    encaissements_clients_lies_a_une_entree_de_la_periode: sum(payments.filter(linked).map(p => financialCents(p.montant))) / 100,
    encaissements_clients_sans_lien_transaction: sum(payments.filter(p => p.transaction_id === null).map(p => financialCents(p.montant))) / 100,
    encaissements_clients_avec_lien_non_present_dans_les_entrees_de_la_periode: sum(payments.filter(p => p.transaction_id !== null && !linked(p)).map(p => financialCents(p.montant))) / 100,
    regle: "Les entrées et les règlements clients se recouvrent : ne jamais les additionner. La différence ne prouve pas une anomalie. Un lien non présent peut concerner une autre période ou un mouvement non vérifiable dans ce périmètre. Sans lien explicite, aucun rapprochement par montant, date ou nom n’est supposé.",
  };
}
