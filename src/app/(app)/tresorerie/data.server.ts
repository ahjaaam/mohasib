import "server-only";

import type { BankBalance, ExpectedMovement } from "@/lib/cash-forecast";
import type { createAdminClient } from "@/lib/supabase/admin";
import { bankStatementKey, type BankAccount, type BankMovementDay, type BankStatement } from "@/lib/bank-account-workspace";
import { bankStatementDetails } from "@/lib/bank-statement-details";
import { makeStatementSnapshot, statementAccount, statementSnapshot } from "@/lib/bank-statement-snapshot.server";
import { formatDateInTimeZone } from "@/lib/dashboard-deadlines";
import type { createClient } from "@/lib/supabase/server";

type TreasuryDb = ReturnType<typeof createAdminClient>;
type TreasuryAccount = BankBalance & {
  statement_account_key: string | null;
  statement_reference_suffix?: string | null;
};
const maskedAccountName = /^Compte •••• ([A-Z0-9]{4})$/;
export type ArchivedStatement = { id: string; file_name: string | null; created_at: string; treasury_statement: unknown };
export type StatementBalance = Omit<BankBalance, "current_balance"> & { current_balance: number | null };

type EarlierStatement = {
  id: string;
  bank_name: string | null;
  account_number: string;
  period_end: string | null;
  closing_balance: number | null;
  created_at: string;
};

async function collectPages<T>(
  load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code: string } | null }>,
) {
  const rows: T[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await load(offset, offset + pageSize - 1);
    if (error || !data) {
      if (error && ["42703", "42P01", "PGRST204", "PGRST205"].includes(error.code)) {
        return { kind: "schema-pending" } as const;
      }
      console.error("[tresorerie] Query failed", error?.code);
      return { kind: "error" } as const;
    }
    rows.push(...data);
    if (data.length < pageSize) return { kind: "ready", rows } as const;
  }
}

function loadTreasuryAccountRows(db: TreasuryDb, companyId: string, includeReferenceSuffix = false) {
  const columns = "id,name,bank_name,currency,current_balance,balance_as_of,updated_at,statement_account_key";
  return collectPages<TreasuryAccount>((from, to) => db.from("treasury_accounts")
    .select(includeReferenceSuffix ? `${columns},statement_reference_suffix` : columns)
    .eq("company_id", companyId).eq("account_type", "bank").eq("is_active", true)
    .order("name").order("id").range(from, to).returns<TreasuryAccount[]>());
}

export async function loadTreasuryAccounts(db: TreasuryDb, companyId: string) {
  const result = await loadTreasuryAccountRows(db, companyId);
  if (result.kind !== "ready") return result;

  const statementAccounts: BankBalance[] = [];
  const legacyAccounts: BankBalance[] = [];
  for (const { statement_account_key, ...account } of result.rows) {
    if (!statement_account_key) legacyAccounts.push(account);
    else if (account.balance_as_of !== null) statementAccounts.push(account);
  }
  return { kind: "ready", statementAccounts, legacyAccounts } as const;
}

export async function loadBankBalances(db: TreasuryDb, companyId: string, ownerId: string, canRecover: boolean, includeStatementHistory = false) {
  const [accounts, earlier, archives] = await Promise.all([
    loadTreasuryAccountRows(db, companyId, includeStatementHistory),
    collectPages<EarlierStatement>((from, to) => db.from("bank_statements")
      .select("id,bank_name,account_number,period_end,closing_balance,created_at")
      .or(`company_id.eq.${companyId},and(company_id.is.null,user_id.eq.${ownerId})`)
      .not("account_number", "is", null)
      .order("id").range(from, to).returns<EarlierStatement[]>()),
    (canRecover || includeStatementHistory) ? collectPages<ArchivedStatement>((from, to) => db.from("company_documents")
      .select("id,file_name,created_at,treasury_statement")
      .eq("user_id", ownerId).is("dossier_id", null).eq("document_category", "Relevé bancaire")
      .match(includeStatementHistory && !canRecover ? { "treasury_statement->>companyId": companyId } : {})
      .order("created_at", { ascending: false }).order("id").range(from, to).returns<ArchivedStatement[]>()) : null,
  ]);

  const latest = new Map<string, StatementBalance>();
  const savedByKey = new Map<string, BankBalance>();
  const referenceSuffixes = new Map<string, string>();
  for (const { statement_account_key, statement_reference_suffix, ...row } of accounts.kind === "ready" ? accounts.rows : []) {
    if (statement_account_key) {
      const suffix = statement_reference_suffix ?? maskedAccountName.exec(row.name)?.[1];
      if (suffix) referenceSuffixes.set(statement_account_key, suffix);
      savedByKey.set(statement_account_key, row);
      latest.set(statement_account_key, row.balance_as_of === null ? { ...row, current_balance: null } : row);
    }
  }
  const legacyHistory: BankStatement[] = [];
  for (const row of earlier.kind === "ready" ? earlier.rows : []) {
    const reference = bankStatementDetails.shape.accountReference.safeParse(row.account_number);
    if (!reference.success) continue;
    // Earlier reconciliation imports were denominated in MAD and used zero for missing balances.
    const updatedAt = row.created_at;
    const amount = Number(row.closing_balance);
    const closingBalance = row.period_end && Number.isFinite(amount) && amount !== 0 ? amount : null;
    const snapshot = makeStatementSnapshot(companyId, {
      accountReference: reference.data, bankName: row.bank_name ?? "", currency: "MAD",
      closingBalance: closingBalance ?? 0, closingDate: row.period_end ?? "",
    });
    referenceSuffixes.set(snapshot.accountKey, reference.data.slice(-4));
    if (includeStatementHistory && snapshot.closingDate) {
      legacyHistory.push({ accountKey: snapshot.accountKey, name: snapshot.accountName, bankName: snapshot.bankName,
        currency: snapshot.currency, closingDate: snapshot.closingDate, closingBalance,
        legacyStatementId: row.id, uploadedAt: row.created_at });
    }
    const previous = latest.get(snapshot.accountKey);
    const previousDate = previous?.balance_as_of ?? "";
    const statementDate = closingBalance === null ? "" : snapshot.closingDate;
    if (previous && (previousDate > statementDate
      || (previousDate === statementDate && Date.parse(previous.updated_at) >= Date.parse(updatedAt)))) continue;
    const saved = savedByKey.get(snapshot.accountKey);
    latest.set(snapshot.accountKey, {
      id: saved?.id ?? row.id, name: saved?.name ?? snapshot.accountName,
      bank_name: saved?.bank_name ?? snapshot.bankName, currency: snapshot.currency,
      current_balance: closingBalance, balance_as_of: row.period_end, updated_at: updatedAt,
    });
  }

  const balances = [...latest.values()].sort((a, b) => a.name.localeCompare(b.name));
  const recoverable = (!canRecover ? [] : archives?.kind === "ready" ? archives.rows : []).flatMap(archive => {
    const association = statementAccount.safeParse(archive.treasury_statement).data;
    if (association && association.companyId !== companyId) return [];
    const snapshot = statementSnapshot.safeParse(archive.treasury_statement).data;
    const account = snapshot?.accountKey ? savedByKey.get(snapshot.accountKey) : undefined;
    if (account?.balance_as_of && snapshot && (account.balance_as_of > snapshot.closingDate
      || (account.balance_as_of === snapshot.closingDate
        && Date.parse(account.updated_at) >= Date.parse(archive.created_at)))) return [];
    return [{ id: archive.id, fileName: archive.file_name, uploadedAt: archive.created_at, detailsSaved: Boolean(snapshot) }];
  });
  const bankAccounts = new Map<string, BankAccount>();
  const statementHistory = new Map<string, BankStatement>();
  if (includeStatementHistory) {
    for (const [accountKey, account] of latest) {
      bankAccounts.set(accountKey, {
        accountKey, name: account.name, bankName: account.bank_name, currency: account.currency,
        closingBalance: account.current_balance, closingDate: account.balance_as_of,
      });
    }
    const archivedDates = new Set<string>();
    for (const archive of archives?.kind === "ready" ? archives.rows : []) {
      const association = statementAccount.safeParse(archive.treasury_statement).data;
      if (!association || association.companyId !== companyId) continue;
      const { accountKey, accountName, bankName, currency } = association;
      const suffix = maskedAccountName.exec(accountName)?.[1];
      if (suffix && !referenceSuffixes.has(accountKey)) referenceSuffixes.set(accountKey, suffix);
      const current = bankAccounts.get(accountKey);
      const snapshot = statementSnapshot.safeParse(archive.treasury_statement).data;
      const closingDate = snapshot?.closingDate ?? null;
      const closingBalance = snapshot?.closingBalance ?? null;
      const entry = { accountKey, name: current?.name ?? accountName, bankName: current?.bankName ?? bankName,
        currency, closingDate, closingBalance };
      const archivedEntry = { ...entry, archiveId: archive.id, uploadedAt: archive.created_at };
      if (!snapshot || !closingDate) {
        statementHistory.set(archive.id, archivedEntry);
        continue;
      }
      const historyKey = `${accountKey}:${closingDate}`;
      if (archivedDates.has(historyKey)) continue;
      archivedDates.add(historyKey);
      statementHistory.set(historyKey, archivedEntry);
      if (!current?.closingDate || current.closingDate < closingDate
        || (current.closingDate === closingDate && current.closingBalance === null)) bankAccounts.set(accountKey, entry);
    }
    for (const entry of legacyHistory) {
      const id = `${entry.accountKey}:${entry.closingDate}`;
      const current = bankAccounts.get(entry.accountKey);
      const namedEntry = { ...entry, name: current?.name ?? entry.name, bankName: current?.bankName ?? entry.bankName };
      const archived = statementHistory.get(id);
      if (!archived) statementHistory.set(id, namedEntry);
      else if (archived.archiveId && !archived.legacyStatementId && archived.closingBalance === entry.closingBalance) {
        statementHistory.set(id, { ...archived, legacyStatementId: entry.legacyStatementId });
      } else {
        statementHistory.set(bankStatementKey(entry), namedEntry);
      }
      if (entry.closingBalance !== null && entry.closingDate
        && (!current?.closingDate || current.closingDate < entry.closingDate || current.closingBalance === null)) {
        bankAccounts.set(entry.accountKey, namedEntry);
      }
    }
    for (const account of bankAccounts.values()) {
      if (!account.closingDate || account.closingBalance === null) continue;
      const historyKey = `${account.accountKey}:${account.closingDate}`;
      if (!statementHistory.has(historyKey)) statementHistory.set(historyKey, account);
    }
  }

  return {
    balances,
    recoverable,
    bankAccounts: [...bankAccounts.values()]
      .map(account => ({ ...account, referenceSuffix: referenceSuffixes.get(account.accountKey) ?? null }))
      .sort((a, b) => (b.closingDate ?? "").localeCompare(a.closingDate ?? "") || a.name.localeCompare(b.name)),
    statementHistory: [...statementHistory.values()].sort((a, b) =>
      (b.closingDate ?? b.uploadedAt ?? "").localeCompare(a.closingDate ?? a.uploadedAt ?? "")),
    schemaPending: accounts.kind === "schema-pending",
    loadFailed: accounts.kind === "error" || earlier.kind !== "ready" || archives?.kind === "error",
  };
}

type VerifiedBankImport = {
  id: string;
  account_key: string | null;
  closing_date: string;
  closing_balance: number;
  created_at: string;
};

export async function loadVerifiedBankImports(db: TreasuryDb, ownerId: string) {
  return collectPages<VerifiedBankImport>((from, to) => db.from("bank_statement_imports")
    .select("id,account_key,closing_date,closing_balance,created_at")
    .eq("owner_id", ownerId).is("dossier_id", null)
    .order("id").range(from, to).returns<VerifiedBankImport[]>());
}

export function loadExpectedMovements(db: TreasuryDb, companyId: string) {
  return collectPages<ExpectedMovement>((from, to) => db.from("treasury_expected_movements")
    .select("id,account_id,label,expected_on,direction,amount,updated_at")
    .eq("company_id", companyId).is("removed_at", null)
    .order("expected_on").order("id").range(from, to).returns<ExpectedMovement[]>());
}

type AccountMovement = {
  statement_account_key: string;
  date: string;
  amount: number;
  type: "income" | "expense";
};

export async function loadRecentBankMovements(
  db: Awaited<ReturnType<typeof createClient>>,
  ownerId: string,
  today = new Date(),
) {
  const end = formatDateInTimeZone(today, "Africa/Casablanca");
  const start = new Date(`${end}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 29);
  const days = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    return date.toISOString().slice(0, 10);
  });

  const result = await collectPages<AccountMovement>((from, to) => db.from("transactions")
    .select("statement_account_key,date,amount,type")
    .eq("user_id", ownerId).is("dossier_id", null)
    .not("statement_account_key", "is", null)
    .gte("date", days[0]).lte("date", end)
    .order("date").order("id").range(from, to).returns<AccountMovement[]>());
  if (result.kind !== "ready") return null;

  const byAccount = new Map<string, Record<string, BankMovementDay>>();
  for (const row of result.rows) {
    const amount = Math.abs(Number(row.amount));
    if (!Number.isFinite(amount) || amount === 0) continue;

    let accountDays = byAccount.get(row.statement_account_key);
    if (!accountDays) {
      accountDays = Object.fromEntries(days.map(date => [date, { date, incoming: 0, outgoing: 0 }]));
      byAccount.set(row.statement_account_key, accountDays);
    }
    const day = accountDays[row.date];
    if (row.type === "income") day.incoming += amount;
    else day.outgoing += amount;
  }
  return Object.fromEntries(Array.from(byAccount, ([key, accountDays]) => [key, Object.values(accountDays)]));
}
