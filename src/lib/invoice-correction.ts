import { invoicePreviewAmounts, type InvoiceLine } from "./chat-workflows";
export type CorrectionSource = { status: string; items: InvoiceLine[]; tax_rate: number; subtotal: number; tax_amount: number; total: number; discount_amount?: number | null; currency?: string | null };
function cents(value: number) { return Math.round(value * 100); }
export function calculateInvoiceCorrection(source: CorrectionSource, input: Record<string, unknown>) {
  if ((source.currency ?? "MAD") !== "MAD" || Number(source.discount_amount ?? 0) !== 0 || !source.items?.length || source.items.some(i => Number(i.tva_rate ?? source.tax_rate) !== Number(source.tax_rate))) throw new Error("Cette facture comporte des options qui nécessitent l’éditeur de factures (devise, remise ou TVA multiples).");
  const original = invoicePreviewAmounts({ items: source.items }, Number(source.tax_rate));
  if (["subtotal", "tax_amount", "total"].some(key => cents(original[key as "total"]) !== cents(Number(source[key as "total"])))) throw new Error("Les arrondis de cette facture nécessitent une vérification dans l’éditeur.");
  const draft = source.status === "draft";
  if (!draft && input.tax_rate !== undefined && Number(input.tax_rate) !== Number(source.tax_rate)) throw new Error("Une modification de TVA sur une facture émise nécessite une annulation par avoir puis une nouvelle facture. Ne modifiez pas l’original.");
  if (input.quantity !== undefined && input.items !== undefined) throw new Error("Précisez une quantité unique ou les lignes complètes, pas les deux.");
  if (input.quantity !== undefined && source.items.length !== 1) throw new Error("Plusieurs prestations figurent sur cette facture. Précisez quelle ligne doit être corrigée.");
  if (input.cancel === true && draft) throw new Error("Pour annuler ce brouillon, utilisez sa fiche. Aucune écriture ni aucun avoir n’est nécessaire.");
  const rawTarget = input.cancel === true ? [] : input.items ?? source.items.map(i => ({ ...i, quantity: input.quantity ?? i.quantity }));
  if (!Array.isArray(rawTarget) || rawTarget.length > 30) throw new Error("Les lignes de correction sont invalides.");
  const target: Array<{ description: string; quantity: number; unit_price: number }> = rawTarget.map((i: any) => {
    const quantity = Number(i.quantity), unit_price = Number(i.unit_price);
    if (!i.description || typeof i.description !== "string" || i.description.length > 500 || !Number.isFinite(quantity) || quantity < 0 || quantity > 1000000 || !Number.isFinite(unit_price) || unit_price < 0) throw new Error("Description, quantité ou prix de correction invalide.");
    return { description: i.description.trim(), quantity, unit_price };
  });
  const tax = draft ? Number(input.tax_rate ?? source.tax_rate) : Number(source.tax_rate);
  const targetItems = (target as Array<{ description: string; quantity: number; unit_price: number }>).filter(i => i.quantity > 0);
  if (draft && !targetItems.length) throw new Error("Un brouillon corrigé doit contenir au moins une prestation.");
  const corrected = targetItems.length ? invoicePreviewAmounts({ items: targetItems }, tax) : { items: [] as InvoiceLine[], subtotal: 0, tax_amount: 0, total: 0 };
  if (draft) return { mode: "draft_update" as const, corrected, credit: null };
  if (input.cancel !== true && (target.length !== source.items.length || target.some((i: any, index: number) => i.description !== source.items[index].description || i.quantity > Number(source.items[index].quantity) || i.unit_price > Number(source.items[index].unit_price)))) throw new Error("Une facture émise ne peut pas être réécrite ou augmentée ici. Précisez une réduction des lignes d’origine, ou utilisez une annulation par avoir et une nouvelle facture.");
  const creditItems = original.items.map((line, index) => {
    const next = (target as any[])[index];
    const delta = cents(Number(line.amount)) - (next ? cents(next.quantity * next.unit_price) : 0);
    return { description: `Correction — ${line.description}`, quantity: 1, unit_price: delta / 100 };
  }).filter(i => i.unit_price > 0);
  if (!creditItems.length) throw new Error("Cette correction ne réduit pas le montant de la facture.");
  const credit = invoicePreviewAmounts({ items: creditItems }, tax);
  if (cents(credit.total) !== cents(Number(source.total)) - cents(corrected.total) || cents(credit.tax_amount) !== cents(Number(source.tax_amount)) - cents(corrected.tax_amount)) throw new Error("La TVA de la correction nécessite un ajustement d’arrondi dans l’éditeur d’avoirs.");
  return { mode: "credit_note" as const, corrected, credit };
}
