import { formatCentimes, toCentimes } from "./money";
import { isFinancialDate } from "./period";

export function extractedTotalsDifference(record: Record<string, unknown>) {
  function read(value: unknown) {
    if (typeof value !== "string" && typeof value !== "number") return null;
    try { return toCentimes(value); } catch { return null; }
  }
  const ht = read(record.amount_ht);
  const vat = read(record.tva_amount);
  const ttc = read(record.amount_ttc ?? record.amount);
  if (ht === null || vat === null || ttc === null) return null;
  const discount = read(record.discount_amount) ?? BigInt(0);
  const difference = ht + vat - discount - ttc;
  return difference < BigInt(0) ? -difference : difference;
}

export function reviewPurchaseEvidence(
  original: Record<string, unknown>, confirmed: Record<string, unknown>, today: string, tolerance: number, reason: unknown,
) {
  if (!isFinancialDate(confirmed.date) || confirmed.date < "2000-01-01" || confirmed.date > today) {
    return { error: "Renseignez une date d’achat valide entre 2000 et aujourd’hui.", overrideRequired: false };
  }
  if (extractedTotalsDifference(confirmed) !== BigInt(0)) {
    return { error: "Les montants corrigés doivent respecter exactement HT + TVA − remises = TTC.", overrideRequired: false };
  }
  const difference = extractedTotalsDifference(original);
  const rawDateInvalid = !isFinancialDate(original.date) || original.date < "2000-01-01" || original.date > today;
  if (difference === BigInt(0) && !rawDateInvalid) return null;
  if (typeof reason === "string" && reason.trim().length >= 5 && reason.trim().length <= 500) return null;
  const issue = difference === null ? "Montants extraits incomplets."
    : difference > BigInt(tolerance) ? `Écart d’extraction de ${formatCentimes(difference)} MAD au-delà de la tolérance.`
    : difference > BigInt(0) ? `Avertissement d’arrondi de ${formatCentimes(difference)} MAD.` : "Date extraite non plausible.";
  return { error: `${issue} Motivez l’acceptation des données corrigées.`, overrideRequired: true };
}
