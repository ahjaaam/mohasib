import { bankStatementDetails, statementCurrency } from "./bank-statement-details";

export type BankAccount = {
  accountKey: string;
  name: string;
  bankName: string | null;
  referenceSuffix?: string | null;
  currency: string;
  closingBalance: number | null;
  closingDate: string | null;
};

export type BankStatement = BankAccount & {
  archiveId?: string;
  uploadedAt?: string;
  importId?: string;
  legacyStatementId?: string;
};

export function bankStatementKey(statement: BankStatement) {
  if (statement.importId) return `import:${statement.importId}`;
  if (statement.legacyStatementId) return `legacy:${statement.legacyStatementId}`;
  if (statement.archiveId) return `archive:${statement.archiveId}`;
  return `balance:${statement.accountKey}:${statement.closingDate}`;
}

export function belongsToBankStatement(movement: {
  bank_statement_import_id?: string | null;
  bank_line?: { statement_id: string | null } | null;
  statement_lines?: { statement_id: string | null }[] | null;
}, statement: BankStatement) {
  if (statement.importId) return movement.bank_statement_import_id === statement.importId;
  if (!statement.legacyStatementId || movement.bank_statement_import_id) return false;
  return movement.bank_line
    ? movement.bank_line.statement_id === statement.legacyStatementId
    : Boolean(movement.statement_lines?.length === 1
      && movement.statement_lines[0].statement_id === statement.legacyStatementId);
}

export type BankMovementDay = { date: string; incoming: number; outgoing: number };

export async function importedBankAccountKey(reference: string, currency: string) {
  const normalized = bankStatementDetails.shape.accountReference.safeParse(reference).data;
  const code = statementCurrency.safeParse(currency).data;
  if (!normalized || !code) return null;

  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${code}:${normalized}`));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function importedRunningBalance(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const parsed = bankStatementDetails.shape.closingBalance.safeParse(String(value).replace(/\s/g, "").replace(/^−/, "-"));
  return parsed.success ? parsed.data : null;
}
