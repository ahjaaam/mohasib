import { formatCentimes, outstandingCentimes, sumCentimes, toCentimes, type Decimal } from "./money";
import { addFinancialDays, inFinancialPeriod, isFinancialDate } from "./period";

export const FINANCE_METRICS = {
  grossBilledHt: "Facturation brute HT",
  billedHt: "Facturation nette HT",
  billedVat: "TVA sur factures",
  creditVat: "TVA sur avoirs",
  netBilledVat: "TVA facturée nette",
  ledgerRevenue: "Chiffre d’affaires comptable",
  ledgerExpenses: "Charges comptables",
  ledgerDebit: "Débits comptabilisés",
  ledgerCredit: "Crédits comptabilisés",
  receivables: "Créances clients",
  overdueReceivables: "Créances clients échues",
  customerCash: "Encaissements clients affectés",
  customerCredits: "Avoirs clients émis TTC",
  unappliedCustomerCredits: "Crédit client non affecté",
  customerRefunds: "Remboursements clients",
  payables: "Dettes fournisseurs",
  overduePayables: "Dettes fournisseurs échues",
  collectedVat: "TVA collectée comptabilisée",
  deductibleVat: "TVA récupérable comptabilisée",
  cashIn: "Entrées bancaires",
  cashOut: "Sorties bancaires",
  cashBalance: "Solde bancaire sur comptes vérifiés",
} as const;

export type FinanceMetric = keyof typeof FINANCE_METRICS;
type BalanceDocument = { id: string; date: string; due: string | null; total: Decimal };
type Invoice = BalanceDocument & { kind: "invoice" | "credit"; linkedId: string | null; clientId: string | null; currency: string; ht: Decimal; discount: Decimal; vat: Decimal };
type Purchase = BalanceDocument & { ht: Decimal; vat: Decimal };
type Payment = { id: string; date: string; documentId: string; amount: Decimal; kind: "client" | "supplier" };
type LedgerLine = { id: string; date: string; sourceType: string | null; sourceId: string | null; account: string; debit: Decimal; credit: Decimal };
type Movement = { id: string; date: string; amount: Decimal; accountKey: string | null; currency: string; transfer: boolean };
type Statement = { id: string; date: string; accountKey: string | null; opening: Decimal; closing: Decimal; movementNet: Decimal };

export type FinanceEvidence = {
  asOf: string;
  today: string;
  from: string;
  until: string;
  accounts: { bank: string; collectedVat: string; deductibleVat: string };
  invoices: Invoice[];
  purchases: Purchase[];
  payments: Payment[];
  ledger: LedgerLine[];
  movements: Movement[];
  statements: Statement[];
  supplierCredits: { id: string; documentId: string; date: string; amount: Decimal }[];
  collections: { id: string; date: string; unallocated: Decimal }[];
  refunds: { id: string; date: string; amount: Decimal }[];
};

export type FinanceTrace = {
  id: string;
  source: "invoice" | "purchase" | "ledger" | "payment" | "movement" | "statement" | "collection" | "refund";
  date: string;
  cents: string;
  evidenceIds?: string[];
};

type TraceInput = Omit<FinanceTrace, "cents">;

function groupBy<Row, Key>(rows: readonly Row[], keyOf: (row: Row) => Key) {
  const groups = new Map<Key, Row[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const existing = groups.get(key);
    if (existing) existing.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

export function calculateFinanceReport(evidence: FinanceEvidence) {
  const traces = Object.fromEntries(Object.keys(FINANCE_METRICS).map(metric => [metric, [] as FinanceTrace[]])) as Record<FinanceMetric, FinanceTrace[]>;
  const totals = Object.fromEntries(Object.keys(FINANCE_METRICS).map(metric => [metric, BigInt(0)])) as Record<FinanceMetric, bigint>;
  const included = (date: string) => inFinancialPeriod(date, evidence);
  const asOfDate = evidence.today < evidence.until ? evidence.today : addFinancialDays(evidence.until, -1);
  const effective = (date: string) => isFinancialDate(date) && date <= evidence.today && date < evidence.until;
  function add(key: FinanceMetric, item: TraceInput, cents: bigint) {
    totals[key] += cents;
    traces[key].push({ ...item, cents: String(cents) });
  }
  const expected = new Map<string, { type: "invoice" | "purchase" | "movement"; amount: bigint }>();
  const ledgerGroups = new Map<string, { amount: bigint; lineIds: string[] }>();
  const ledgerIdsBySource = groupBy(evidence.ledger.filter(row => included(row.date)), row => row.sourceType + ":" + row.sourceId);
  const paymentByDocument = groupBy(evidence.payments.filter(payment => effective(payment.date)), payment => payment.kind + ":" + payment.documentId);
  const supplierCredits = groupBy(evidence.supplierCredits.filter(credit => effective(credit.date)), credit => credit.documentId);
  const invoices = evidence.invoices.filter(invoice => effective(invoice.date) && invoice.currency === "MAD");
  const creditsByInvoice = groupBy(invoices.filter(invoice => invoice.kind === "credit" && invoice.linkedId), invoice => invoice.linkedId);
  for (const doc of invoices) {
    const item = { id: doc.id, date: doc.date, source: "invoice" } as const;
    const credit = doc.kind === "credit";
    const ht = toCentimes(doc.ht) - toCentimes(doc.discount);
    const vat = toCentimes(doc.vat);
    if (included(doc.date)) {
      if (!credit) add("grossBilledHt", item, toCentimes(doc.ht));
      add("billedHt", item, credit ? -ht : ht);
      add(credit ? "creditVat" : "billedVat", item, vat);
      add("netBilledVat", item, credit ? -vat : vat);
      if (credit) add("customerCredits", item, toCentimes(doc.total));
      expected.set((credit ? "avoir_client" : "invoice") + ":" + doc.id, {
        type: "invoice", amount: credit ? -ht : ht,
      });
    }
    if (credit) continue;
    const payments = paymentByDocument.get("client:" + doc.id) ?? [];
    const linkedCredits = (creditsByInvoice.get(doc.id) ?? []).filter(note => note.clientId === doc.clientId);
    const open = outstandingCentimes(toCentimes(doc.total), sumCentimes(payments, row => row.amount),
      sumCentimes(linkedCredits, row => row.total));
    if (open > BigInt(0)) {
      const trace = { ...item, evidenceIds: [...payments.map(row => row.id), ...linkedCredits.map(row => row.id)] };
      add("receivables", trace, open);
      if (doc.due && doc.due < asOfDate) add("overdueReceivables", trace, open);
    }
    for (const payment of payments) if (included(payment.date)) add("customerCash", { ...payment, source: "payment" }, toCentimes(payment.amount));
  }
  for (const doc of evidence.purchases.filter(purchase => effective(purchase.date))) {
    if (included(doc.date)) expected.set("purchase:" + doc.id, { type: "purchase", amount: toCentimes(doc.ht) });
    const payments = paymentByDocument.get("supplier:" + doc.id) ?? [];
    const credits = supplierCredits.get(doc.id) ?? [];
    const open = outstandingCentimes(toCentimes(doc.total), sumCentimes(payments, row => row.amount), sumCentimes(credits, row => row.amount));
    if (open > BigInt(0)) {
      const trace = { id: doc.id, date: doc.date, source: "purchase", evidenceIds: [...payments, ...credits].map(row => row.id) } as const;
      add("payables", trace, open);
      if (doc.due && doc.due < asOfDate) add("overduePayables", trace, open);
    }
  }
  for (const collection of evidence.collections.filter(row => effective(row.date))) {
    add("unappliedCustomerCredits", { id: collection.id, date: collection.date, source: "collection" }, toCentimes(collection.unallocated));
  }
  for (const refund of evidence.refunds.filter(row => included(row.date))) {
    add("customerRefunds", { id: refund.id, date: refund.date, source: "refund" }, toCentimes(refund.amount));
  }

  const latest = new Map<string, Statement>();
  const discrepancies: { source: string; id: string; expected: string; recorded: string; delta: string; lineIds: string[] }[] = [];
  function compare(source: string, id: string, expectedAmount: bigint, recorded: bigint, lineIds: string[]) {
    if (expectedAmount !== recorded) discrepancies.push({
      source, id, expected: formatCentimes(expectedAmount), recorded: formatCentimes(recorded),
      delta: formatCentimes(recorded - expectedAmount), lineIds,
    });
  }
  for (const statement of evidence.statements.filter(row => effective(row.date))) {
    if (statement.accountKey && (!latest.has(statement.accountKey) || latest.get(statement.accountKey)!.date < statement.date)) latest.set(statement.accountKey, statement);
    if (included(statement.date)) compare("statement", statement.id, toCentimes(statement.opening) + toCentimes(statement.movementNet), toCentimes(statement.closing), []);
  }
  for (const statement of latest.values()) add("cashBalance", { id: statement.id, date: statement.date, source: "statement" }, toCentimes(statement.closing));
  for (const move of evidence.movements.filter(row => effective(row.date) && row.currency === "MAD")) {
    const amount = toCentimes(move.amount);
    if (included(move.date)) {
      expected.set("bank:" + move.id, { type: "movement", amount });
      if (!move.transfer) add(amount < BigInt(0) ? "cashOut" : "cashIn", { id: move.id, date: move.date, source: "movement" }, amount < BigInt(0) ? -amount : amount);
    }
    const statement = move.accountKey ? latest.get(move.accountKey) : null;
    if (statement && move.date > statement.date) add("cashBalance", { id: move.id, date: move.date, source: "movement" }, amount);
  }
  for (const line of evidence.ledger.filter(row => included(row.date))) {
    const trace = { id: line.id, date: line.date, source: "ledger", evidenceIds: line.sourceId ? [line.sourceId] : [] } as const;
    const debit = toCentimes(line.debit), credit = toCentimes(line.credit);
    add("ledgerDebit", trace, debit);
    add("ledgerCredit", trace, credit);
    const revenue = /^(711|712)/.test(line.account);
    const expense = /^[26]/.test(line.account);
    if (revenue) add("ledgerRevenue", trace, credit - debit);
    if (line.account.startsWith("6")) add("ledgerExpenses", trace, debit - credit);
    if (line.account === evidence.accounts.collectedVat) add("collectedVat", trace, credit - debit);
    if (line.account === evidence.accounts.deductibleVat) add("deductibleVat", trace, debit - credit);
    const key = line.sourceType + ":" + line.sourceId;
    const comparison = (line.sourceType === "invoice" || line.sourceType === "avoir_client") && revenue ? credit - debit
      : line.sourceType === "purchase" && expense ? debit - credit
      : line.sourceType === "bank" && line.account === evidence.accounts.bank ? debit - credit
      : null;
    if (comparison !== null) {
      const group = ledgerGroups.get(key) ?? { amount: BigInt(0), lineIds: [] };
      group.amount += comparison;
      group.lineIds.push(line.id);
      ledgerGroups.set(key, group);
    }
  }
  for (const [key, doc] of expected) {
    const ledger = ledgerGroups.get(key);
    compare(doc.type, key.split(":")[1], doc.amount, ledger?.amount ?? BigInt(0), ledger?.lineIds ?? (ledgerIdsBySource.get(key) ?? []).map(row => row.id));
    ledgerGroups.delete(key);
  }
  for (const [key, group] of ledgerGroups) compare("ledger", key, BigInt(0), group.amount, group.lineIds);
  return {
    asOf: evidence.asOf, from: evidence.from, until: evidence.until,
    cashAccountCount: latest.size, excludedForeignInvoices: evidence.invoices.filter(invoice => included(invoice.date) && invoice.currency !== "MAD").length,
    totals: Object.fromEntries(Object.entries(totals).map(([key, value]) => [key, formatCentimes(value)])) as Record<FinanceMetric, string>,
    traces, discrepancies,
  };
}
