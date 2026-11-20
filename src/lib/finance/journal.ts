import { centimesNumber, formatCentimes, toCentimes, type Decimal } from "./money";

type LedgerAmount = {
  compte: string;
  debit: Decimal | null;
  credit: Decimal | null;
};

export function summarizeJournal(lines: readonly LedgerAmount[]) {
  let debit = BigInt(0);
  let credit = BigInt(0);
  let revenue = BigInt(0);
  let expenses = BigInt(0);
  const accounts = new Map<string, { debit: bigint; credit: bigint }>();
  for (const line of lines) {
    const lineDebit = toCentimes(line.debit ?? 0);
    const lineCredit = toCentimes(line.credit ?? 0);
    debit += lineDebit;
    credit += lineCredit;
    if (/^(711|712)/.test(line.compte)) revenue += lineCredit - lineDebit;
    if (line.compte.startsWith("6")) expenses += lineDebit - lineCredit;
    const account = accounts.get(line.compte) ?? { debit: BigInt(0), credit: BigInt(0) };
    account.debit += lineDebit;
    account.credit += lineCredit;
    accounts.set(line.compte, account);
  }
  return { debit, credit, revenue, expenses, count: lines.length, accounts };
}

export function journalBalanceRows(lines: readonly LedgerAmount[]) {
  return [...summarizeJournal(lines).accounts].map(([account, { debit, credit }]) =>
    [account, centimesNumber(debit), centimesNumber(credit), centimesNumber(debit - credit)] as const);
}

export function journalTotalsForExport(lines: readonly LedgerAmount[]) {
  const result = summarizeJournal(lines);
  return {
    debit: formatCentimes(result.debit), credit: formatCentimes(result.credit),
    balance: formatCentimes(result.debit - result.credit), rowCount: result.count,
  };
}
