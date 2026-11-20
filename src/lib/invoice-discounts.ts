import { centimesNumber, divideRounded, toCentimes, vatByRateBucket } from "./finance/money";

export const DISCOUNT_TYPES = [
  "none",
  "remise_commerciale",
  "rabais",
  "reduction",
  "ristourne",
  "escompte",
] as const;

export type DiscountType = typeof DISCOUNT_TYPES[number];
export type DiscountMode = "percent" | "amount";

export const DISCOUNT_LABELS: Record<DiscountType, string> = {
  none: "Aucune réduction",
  remise_commerciale: "Remise commerciale",
  rabais: "Rabais",
  reduction: "Réduction",
  ristourne: "Ristourne",
  escompte: "Escompte",
};

export function isCommercialDiscount(type: DiscountType | null | undefined) {
  return Boolean(type && type !== "none" && type !== "escompte");
}

export type InvoiceTaxRounding = "rate_bucket" | "line";

type TaxLine = { ht: number; rate: number };

function totalInvoiceTax(lines: TaxLine[], rounding: InvoiceTaxRounding | undefined, numerator: bigint, denominator: bigint) {
  const totals = vatByRateBucket(lines.map(({ ht, rate }) => ({ base: toCentimes(ht), rateBasisPoints: toCentimes(rate) })),
    rounding, { numerator, denominator });
  return totals.reduce((sum, item) => sum + item.vat, BigInt(0));
}

export function calculateInvoiceTax(lines: TaxLine[], rounding: InvoiceTaxRounding = "rate_bucket") {
  return centimesNumber(totalInvoiceTax(lines, rounding, BigInt(1), BigInt(1)));
}

export function computeInvoiceDiscount(input: {
  grossSubtotal: number;
  grossTax: number;
  type: DiscountType;
  mode: DiscountMode;
  value: number;
  taxLines?: TaxLine[];
  rounding?: InvoiceTaxRounding;
}) {
  const grossSubtotal = toCentimes(Math.max(0, Number(input.grossSubtotal) || 0));
  const grossTax = toCentimes(Math.max(0, Number(input.grossTax) || 0));
  const rawValue = toCentimes(Math.max(0, Number(input.value) || 0));
  const zero = BigInt(0);
  const maximumPercent = BigInt(10_000);
  const requested = input.type === "none" ? zero
    : input.mode === "percent" ? divideRounded(grossSubtotal * (rawValue > maximumPercent ? maximumPercent : rawValue), maximumPercent)
    : rawValue;
  const discountAmount = requested > grossSubtotal ? grossSubtotal : requested;
  const netSubtotal = grossSubtotal - discountAmount;
  const taxAmount = grossSubtotal === zero ? zero : input.taxLines
    ? totalInvoiceTax(input.taxLines, input.rounding, netSubtotal, grossSubtotal)
    : divideRounded(grossTax * netSubtotal, grossSubtotal);

  return {
    grossSubtotal: centimesNumber(grossSubtotal),
    discountAmount: centimesNumber(discountAmount),
    netSubtotal: centimesNumber(netSubtotal),
    taxAmount: centimesNumber(taxAmount),
    total: centimesNumber(netSubtotal + taxAmount),
  };
}

export function salesCommercialDiscountAccount(salesAccount: string) {
  return salesAccount.startsWith("711") ? "7119" : "7129";
}

export function purchaseCommercialDiscountAccount(
  expenseAccount: string,
  merchandiseAccount = "6119",
  consumedPurchaseAccount = "6129",
  externalExpenseAccount = "6149",
) {
  if (expenseAccount.startsWith("611")) return merchandiseAccount;
  if (expenseAccount.startsWith("612")) return consumedPurchaseAccount;
  return externalExpenseAccount;
}
