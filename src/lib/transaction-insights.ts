import { centimesNumber, divideRounded, nonNegative, toCentimes } from "./finance/money";
import { bankExpenseCategory, canReviewWithoutInvoice, isBankMovementUncategorized, isRecognizedInternalTransfer } from "./bank-workspace";

type InsightTransaction = {
  id: string;
  type: string;
  amount: number | string;
  category?: string | null;
  currency?: string | null;
  invoice_not_required?: boolean;
};

/** Summarise a date-scoped set of transactions, keeping currencies separate. */
export function buildTransactionInsights(
  transactions: InsightTransaction[],
  currency: string,
  allocations: Record<string, { total: number }>,
) {
  const rows = transactions.filter(transaction => (transaction.currency || "MAD") === currency);
  let incomingCents = BigInt(0);
  let outgoingCents = BigInt(0);
  let transfers = 0;
  let matched = 0;
  let partial = 0;
  let unmatched = 0;
  let verifiedWithoutInvoice = 0;
  let uncategorized = 0;
  const categories = new Map<string, bigint>();

  for (const transaction of rows) {
    const amount = Math.abs(Number(transaction.amount));
    if (!Number.isFinite(amount)) continue;
    const raw = toCentimes(transaction.amount);
    const cents = raw < BigInt(0) ? -raw : raw;
    if (isBankMovementUncategorized(transaction)) uncategorized += 1;
    const allocated = nonNegative(toCentimes(allocations[transaction.id]?.total ?? 0));
    if (allocated >= cents) matched += 1;
    else if (transaction.invoice_not_required && canReviewWithoutInvoice(transaction)) verifiedWithoutInvoice += 1;
    else if (allocated > BigInt(0)) partial += 1;
    else unmatched += 1;

    if (isRecognizedInternalTransfer(transaction)) { transfers += 1; continue; }
    if (transaction.type === "income") incomingCents += cents;
    if (transaction.type === "expense") {
      outgoingCents += cents;
      const category = bankExpenseCategory(transaction);
      categories.set(category, (categories.get(category) ?? BigInt(0)) + cents);
    }
  }

  return {
    count: rows.length,
    incoming: centimesNumber(incomingCents),
    outgoing: centimesNumber(outgoingCents),
    net: centimesNumber(incomingCents - outgoingCents),
    transfers, matched, partial, unmatched, verifiedWithoutInvoice, uncategorized,
    categories: [...categories].map(([label, cents]) => ({
      label, amount: centimesNumber(cents), share: outgoingCents ? Number(divideRounded(cents * BigInt(100), outgoingCents)) : 0,
    })).sort((a, b) => b.amount - a.amount),
  };
}
