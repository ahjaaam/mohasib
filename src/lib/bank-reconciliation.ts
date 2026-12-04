export type ReconciliationMovement = {
  id: string;
  transactionId: string | null;
  date: string;
  description: string;
  currency: string;
  cents: number;
};

export type ReconciliationRow = {
  id: string;
  transactionId: string | null;
  date: string;
  description: string;
  imported: number | null;
  validated: number | null;
  status: "matched" | "unposted" | "amount" | "ledger-only" | "ambiguous";
};

export function isValidatedBankEntry(isValidated: boolean | null, bankTransactionStatus?: string | null) {
  // The booking RPC leaves the ledger flag at its default. The bank workflow
  // explicitly records completion on the linked transaction after booking.
  return isValidated === true || bankTransactionStatus === "posted";
}

export function reconcileBankMonth(imports: ReconciliationMovement[], ledger: ReconciliationMovement[]) {
  const rowsByCurrency = new Map<string, ReconciliationRow[]>();
  const key = (currency: string, transactionId: string) => `${currency}:${transactionId}`;
  const ledgerByTransaction = new Map<string, ReconciliationMovement[]>();
  const importCounts = new Map<string, number>();
  const consumed = new Set<string>();

  function add(currency: string, row: ReconciliationRow) {
    const rows = rowsByCurrency.get(currency) ?? [];
    rows.push(row);
    rowsByCurrency.set(currency, rows);
  }

  for (const entry of ledger) {
    if (!entry.transactionId) continue;
    const id = key(entry.currency, entry.transactionId);
    const entries = ledgerByTransaction.get(id) ?? [];
    entries.push(entry);
    ledgerByTransaction.set(id, entries);
  }

  for (const movement of imports) {
    if (!movement.transactionId) continue;
    const id = key(movement.currency, movement.transactionId);
    importCounts.set(id, (importCounts.get(id) ?? 0) + 1);
  }

  for (const movement of imports) {
    const { currency, transactionId, cents, ...row } = movement;
    const id = transactionId ? key(currency, transactionId) : null;
    const ambiguous = id !== null && (importCounts.get(id) ?? 0) > 1;
    const entries = id && !ambiguous ? ledgerByTransaction.get(id) : undefined;
    const validated = entries?.reduce((sum, entry) => sum + entry.cents, 0) ?? null;
    for (const entry of entries ?? []) consumed.add(entry.id);
    const status = ambiguous ? "ambiguous" : validated === null ? "unposted" : validated === cents ? "matched" : "amount";
    add(currency, { ...row, transactionId, imported: cents, validated, status });
  }

  for (const entry of ledger) {
    if (consumed.has(entry.id)) continue;
    const { currency, cents, ...row } = entry;
    add(currency, { ...row, imported: null, validated: cents, status: "ledger-only" });
  }

  return [...rowsByCurrency].sort(([a], [b]) => a.localeCompare(b)).map(([currency, rows]) => {
    rows.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
    const totals = rows.reduce((result, row) => {
      result.imported += row.imported ?? 0;
      result.validated += row.validated ?? 0;
      if (row.imported !== null) result.importCount += 1;
      if (row.status !== "matched") result.toReview += 1;
      return result;
    }, { imported: 0, validated: 0, importCount: 0, toReview: 0 });
    return { currency, rows, ...totals, difference: totals.imported - totals.validated };
  });
}

export type ReconciliationCurrency = ReturnType<typeof reconcileBankMonth>[number];
export type ReconciliationPeriodTotals = Omit<ReconciliationCurrency, "rows">;

export function summarizeBankReconciliationPeriods(
  imports: ReconciliationMovement[],
  ledger: ReconciliationMovement[],
  periods: { start: string | null }[],
) {
  const byMonth = new Map<string, { imports: ReconciliationMovement[]; ledger: ReconciliationMovement[] }>();

  function addMovements(rows: ReconciliationMovement[], side: "imports" | "ledger") {
    for (const row of rows) {
      const month = row.date.slice(0, 7);
      const bucket = byMonth.get(month) ?? { imports: [], ledger: [] };
      bucket[side].push(row);
      byMonth.set(month, bucket);
    }
  }

  addMovements(imports, "imports");
  addMovements(ledger, "ledger");
  const months = [...byMonth].sort(([a], [b]) => b.localeCompare(a))
    .map(([month, bucket]) => ({ month, currencies: reconcileBankMonth(bucket.imports, bucket.ledger) }));

  return periods.map(({ start }) => {
    const includedMonths = start === null ? months : months.filter(({ month }) => month >= start.slice(0, 7));
    const totals = new Map<string, ReconciliationPeriodTotals>();
    for (const { currencies } of includedMonths) {
      for (const { currency, imported, validated, difference, importCount, toReview } of currencies) {
        const sum = totals.get(currency) ?? { currency, imported: 0, validated: 0, difference: 0, importCount: 0, toReview: 0 };
        sum.imported += imported;
        sum.validated += validated;
        sum.difference += difference;
        sum.importCount += importCount;
        sum.toReview += toReview;
        totals.set(currency, sum);
      }
    }
    return {
      latestMonth: includedMonths[0]?.month,
      currencies: [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    };
  });
}
