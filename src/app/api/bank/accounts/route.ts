import { loadBankBalances, loadVerifiedBankImports } from "@/app/(app)/tresorerie/data.server";
import { bankAccountRegistration, BANK_REFERENCE_LIMIT_MESSAGE } from "@/lib/bank-account-registration";
import { importedBankAccountKey, type BankStatement } from "@/lib/bank-account-workspace";
import { getTreasuryAccess } from "@/lib/treasury-access.server";

export async function GET() {
  const access = await getTreasuryAccess();
  if (access.kind !== "allowed") {
    return Response.json({ error: "Accès aux comptes bancaires indisponible." }, {
      status: access.kind === "anonymous" ? 401 : 403,
    });
  }

  const [{ bankAccounts, statementHistory, loadFailed, schemaPending }, imports] = await Promise.all([
    loadBankBalances(access.db, access.companyId, access.ownerId, false, true),
    loadVerifiedBankImports(access.db, access.ownerId),
  ]);
  const accounts = new Map(bankAccounts.map(account => [account.accountKey, account]));
  const verified: BankStatement[] = imports.kind === "ready" ? imports.rows.map(row => {
    const account = row.account_key ? accounts.get(row.account_key) : undefined;
    return {
      importId: row.id, accountKey: row.account_key ?? "",
      name: account?.name ?? (row.account_key ? "Compte bancaire" : "Sans compte attribué"),
      bankName: account?.bankName ?? null, currency: "MAD",
      closingBalance: Number(row.closing_balance), closingDate: row.closing_date, uploadedAt: row.created_at,
    };
  }) : [];
  const balanceKey = (statement: BankStatement) => JSON.stringify([
    statement.accountKey, statement.closingDate, statement.closingBalance,
  ]);
  const verifiedBalances = new Set(verified.map(balanceKey));
  const statements = [...verified, ...statementHistory.filter(statement =>
    statement.legacyStatementId || !verifiedBalances.has(balanceKey(statement)),
  )].sort((a, b) => (b.closingDate ?? b.uploadedAt ?? "").localeCompare(a.closingDate ?? a.uploadedAt ?? "")
    || (b.uploadedAt ?? "").localeCompare(a.uploadedAt ?? ""));
  return Response.json({ accounts: bankAccounts, statements, loadFailed: loadFailed || schemaPending || imports.kind === "error" }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  const access = await getTreasuryAccess();
  if (access.kind !== "allowed" || !access.canWrite) {
    return Response.json({ error: "Vous ne pouvez pas ajouter de compte bancaire." }, {
      status: access.kind === "anonymous" ? 401 : 403,
    });
  }

  const parsed = bankAccountRegistration.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const issues = parsed.error.issues;
    const error = issues.find(issue => issue.path[0] === "bankName" || issue.message === BANK_REFERENCE_LIMIT_MESSAGE)?.message
      ?? "Vérifiez le nom, la référence du compte et le code de devise.";
    return Response.json({ error }, { status: 400 });
  }

  const { accountReference, bankName, currency, name } = parsed.data;
  const accountKey = await importedBankAccountKey(accountReference, currency);
  const referenceSuffix = accountReference.slice(-4);
  const { error } = await access.db.from("treasury_accounts").insert({
    company_id: access.companyId, statement_account_key: accountKey, account_type: "bank",
    name, bank_name: bankName, currency, created_by: access.userId, statement_reference_suffix: referenceSuffix,
  });
  if (error?.code === "23505") {
    return Response.json({ error: "Ce compte bancaire est déjà enregistré dans cette devise." }, { status: 409 });
  }
  if (error) return Response.json({ error: "Impossible d’ajouter le compte bancaire." }, { status: 500 });

  return Response.json({ accountKey, name, bankName, currency, referenceSuffix, closingBalance: null, closingDate: null }, { status: 201 });
}
