import "server-only";

import { normalizeAccountingSettings } from "@/lib/accounting-settings";
import { isValidatedBankEntry, summarizeBankReconciliationPeriods } from "@/lib/bank-reconciliation";
import { statementCurrency } from "@/lib/bank-statement-details";
import type { requireTreasuryAccess } from "@/lib/treasury-access.server";

type Access = Awaited<ReturnType<typeof requireTreasuryAccess>>;
type Transaction = {
  id: string; date: string; description: string; type: string; amount: number;
  currency: string | null; bank_line_id: string | null; workflow_status: string | null;
};
type LedgerEntry = {
  id: string; source_id: string | null; source_type: string | null;
  date_ecriture: string; libelle: string | null; debit: number; credit: number; is_validated: boolean | null;
};
type LegacyLine = {
  id: string; date: string; description: string | null; amount: number; transaction_id: string | null;
};

async function readPages<T>(
  read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code: string } | null }>,
) {
  const rows: T[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { error, data } = await read(offset, offset + pageSize - 1);
    if (error || !data) {
      console.error("[rapprochement] Query failed", error?.code);
      return null;
    }
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

function cents(amount: number) {
  return Math.round(Number(amount) * 100);
}

function currencyCode(currency: string | null) {
  return statementCurrency.safeParse(currency).data ?? "MAD";
}

export async function loadBankReconciliationBacklog({ db, companyId, ownerId }: Access, through: string) {
  const transactionColumns = "id,date,description,type,amount,currency,bank_line_id,workflow_status";

  const [company, imported, legacy] = await Promise.all([
    db.from("companies").select("accounting_settings").eq("id", companyId).single(),
    readPages<Transaction>((from, to) => db.from("transactions").select(transactionColumns)
      .eq("user_id", ownerId).is("dossier_id", null).eq("source", "bank_import")
      .in("type", ["income", "expense"]).lte("date", through)
      .order("id").range(from, to).returns<Transaction[]>()),
    readPages<LegacyLine>((from, to) => db.from("bank_statement_lines")
      .select("id,date,description,amount,transaction_id,bank_statements!inner(id)")
      .or(`company_id.eq.${companyId},and(company_id.is.null,user_id.eq.${ownerId})`, { referencedTable: "bank_statements" })
      .lte("date", through).order("id").range(from, to).returns<LegacyLine[]>()),
  ]);
  if (company.error || !imported || !legacy) return null;

  const { bankAccount } = normalizeAccountingSettings(company.data.accounting_settings);
  const ledger = await readPages<LedgerEntry>((from, to) => db.from("ecritures_comptables")
    .select("id,source_id,source_type,date_ecriture,libelle,debit,credit,is_validated")
    .eq("company_id", companyId).is("dossier_id", null).eq("compte", bankAccount)
    .or("is_validated.eq.true,source_type.eq.bank").lte("date_ecriture", through)
    .order("id").range(from, to).returns<LedgerEntry[]>());
  if (!ledger) return null;

  const transactionsById = new Map(imported.map(row => [row.id, row]));
  const missingIds = [...new Set(ledger.flatMap(row =>
    row.source_type === "bank" && row.source_id && !transactionsById.has(row.source_id) ? [row.source_id] : [],
  ))];
  const batchSize = 100;
  for (let offset = 0; offset < missingIds.length; offset += batchSize) {
    const { data, error } = await db.from("transactions").select(transactionColumns)
      .eq("user_id", ownerId).is("dossier_id", null)
      .in("id", missingIds.slice(offset, offset + batchSize)).returns<Transaction[]>();
    if (error || !data) return null;
    for (const row of data) transactionsById.set(row.id, row);
  }

  const importedByLine = new Map(imported.filter(row => row.bank_line_id).map(row => [row.bank_line_id, row.id]));
  const legacyImports = legacy.map(row => ({
    id: row.id,
    transactionId: row.transaction_id ?? importedByLine.get(row.id) ?? null,
    date: row.date,
    description: row.description ?? "Mouvement bancaire",
    currency: "MAD",
    cents: cents(row.amount),
  }));
  const legacyTransactionIds = new Set(legacyImports.map(row => row.transactionId));
  const imports = imported.filter(row => !row.bank_line_id && !legacyTransactionIds.has(row.id)).map(row => ({
    id: row.id,
    transactionId: row.id,
    date: row.date,
    description: row.description,
    currency: currencyCode(row.currency),
    cents: row.type === "expense" ? -Math.abs(cents(row.amount)) : Math.abs(cents(row.amount)),
  }));

  const movements = ledger.flatMap(row => {
    const transactionId = row.source_type === "bank" ? row.source_id : null;
    const transaction = transactionId ? transactionsById.get(transactionId) : undefined;
    if (!isValidatedBankEntry(row.is_validated, transaction?.workflow_status)) return [];
    return [{
      id: row.id,
      transactionId: transaction?.id ?? null,
      date: row.date_ecriture,
      description: row.libelle ?? "Écriture bancaire",
      currency: currencyCode(transaction?.currency ?? null),
      cents: cents(row.debit) - cents(row.credit),
    }];
  });

  const [backlog] = summarizeBankReconciliationPeriods([...imports, ...legacyImports], movements, [{ start: null }]);
  return backlog.currencies.reduce((sum, currency) => sum + currency.toReview, 0);
}
