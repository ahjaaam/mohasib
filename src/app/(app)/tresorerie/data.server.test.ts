import { expect, it, vi } from "vitest";
import { loadBankBalances, loadRecentBankMovements } from "./data.server";
import { makeStatementSnapshot, statementAccount } from "../../../lib/bank-statement-snapshot.server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/bank-account-workspace", () => import("../../../lib/bank-account-workspace"));
vi.mock("@/lib/bank-statement-details", () => import("../../../lib/bank-statement-details"));
vi.mock("@/lib/bank-statement-snapshot.server", () => import("../../../lib/bank-statement-snapshot.server"));
vi.mock("@/lib/dashboard-deadlines", () => import("../../../lib/dashboard-deadlines"));

it("uses earlier statement balances and lists archives whose balances still need to be recovered", async () => {
  const companyId = "3abca2a0-4ebe-499c-97f9-9f160da8d66a";
  const snapshot = makeStatementSnapshot(companyId, {
    accountReference: "98765432", bankName: "Bank", currency: "MAD", closingBalance: 75, closingDate: "2026-11-10",
  });
  const tables = {
    treasury_accounts: [
      { id: "new", name: snapshot.accountName, bank_name: "Bank", currency: "MAD",
        statement_account_key: snapshot.accountKey, current_balance: 75, balance_as_of: snapshot.closingDate,
        updated_at: "2026-11-10T12:00:00Z" },
    ],
    bank_statements: [
      { id: "earlier", account_number: "1234 5678", closing_balance: -18.5, period_end: "2026-11-02",
        created_at: "2026-11-03T10:00:00Z" },
      { id: "superseded", account_number: "9876-5432", closing_balance: 25, period_end: "2026-11-05",
        created_at: "2026-11-06T10:00:00Z" },
      { id: "unconfirmed", account_number: "34567890", closing_balance: 0, period_end: "2026-11-04",
        created_at: "2026-11-05T10:00:00Z" },
    ],
    company_documents: [
      { id: "saved", file_name: "saved.pdf", created_at: "2026-11-10T12:00:00Z", treasury_statement: snapshot as unknown },
      { id: "archived", file_name: "archived.pdf", created_at: "2026-11-01T12:00:00Z", treasury_statement: null },
    ],
  };
  const db = {
    from: (table: keyof typeof tables) => ({
      select(columns: string) {
        if (table === "bank_statements" && columns.split(",").includes("imported_at")) {
          throw new Error("The deployed bank_statements table has no imported_at column");
        }
        return this;
      },
      eq() { return this; },
      match() { return this; },
      or() { return this; },
      is() { return this; },
      not() { return this; },
      order() { return this; },
      range() { return this; },
      returns() { return Promise.resolve({ data: tables[table], error: null }); },
    }),
  } as unknown as Parameters<typeof loadBankBalances>[0];

  const result = await loadBankBalances(db, companyId, "owner", true);
  expect(result.balances.map(row => [row.id, row.name, row.current_balance])).toEqual([
    ["earlier", "Compte •••• 5678", -18.5],
    ["new", "Compte •••• 5432", 75],
    ["unconfirmed", "Compte •••• 7890", null],
  ].sort((a, b) => String(a[1]).localeCompare(String(b[1]))));
  expect(result.recoverable).toEqual([
    { id: "archived", fileName: "archived.pdf", uploadedAt: "2026-11-01T12:00:00Z", detailsSaved: false },
  ]);

  const olderStatement = { ...snapshot, closingBalance: 25, closingDate: "2026-11-05" };
  tables.treasury_accounts[0].current_balance = 25;
  Object.assign(tables.treasury_accounts[0], { balance_as_of: olderStatement.closingDate });
  tables.company_documents.unshift({
    id: "older-reimport", file_name: "older.pdf", created_at: "2026-11-11T12:00:00Z", treasury_statement: olderStatement,
  });
  const catalog = await loadBankBalances(db, companyId, "owner", false, true);
  expect(catalog.bankAccounts.find(account => account.accountKey === snapshot.accountKey))
    .toMatchObject({ referenceSuffix: "5432", closingBalance: 75, closingDate: "2026-11-10" });
  expect(catalog.statementHistory.filter(account => account.accountKey === snapshot.accountKey)
    .map(account => account.closingBalance)).toEqual([75, 25]);

  Object.assign(tables.treasury_accounts[0], {
    name: "Compte professionnel", current_balance: 0, balance_as_of: null,
  });
  tables.bank_statements.length = 0;
  tables.company_documents.splice(0, tables.company_documents.length, {
    id: "no-closing", file_name: "movements.csv", created_at: "2026-11-12T12:00:00Z",
    treasury_statement: statementAccount.parse(snapshot),
  });
  const linked = await loadBankBalances(db, companyId, "owner", true, true);
  expect(linked.bankAccounts).toEqual([expect.objectContaining({
    name: "Compte professionnel", referenceSuffix: "5432", closingBalance: null, closingDate: null,
  })]);
  expect(linked.statementHistory).toEqual([expect.objectContaining({
    accountKey: snapshot.accountKey, archiveId: "no-closing", closingBalance: null,
  })]);
  expect(linked.recoverable).toEqual([expect.objectContaining({ id: "no-closing", detailsSaved: false })]);

  Object.assign(tables.treasury_accounts[0], { statement_reference_suffix: "5432" });
  tables.company_documents.length = 0;
  const registered = await loadBankBalances(db, companyId, "owner", false, true);
  expect(registered.bankAccounts).toEqual([expect.objectContaining({
    name: "Compte professionnel", referenceSuffix: "5432",
  })]);
});

it("groups the last 30 Casablanca dates by account and movement direction", async () => {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    returns: vi.fn().mockResolvedValue({
      data: [
        { statement_account_key: "a", date: "2026-10-22", type: "income", amount: 75 },
        { statement_account_key: "a", date: "2026-10-22", type: "income", amount: 30 },
        { statement_account_key: "a", date: "2026-11-20", type: "expense", amount: 25 },
        { statement_account_key: "b", date: "2026-11-20", type: "income", amount: 10 },
      ],
      error: null,
    }),
  };
  const db = { from: vi.fn().mockReturnValue(query) } as unknown as Parameters<typeof loadRecentBankMovements>[0];
  const result = await loadRecentBankMovements(db, "owner", new Date("2026-11-19T23:30:00Z"));

  expect(query.eq).toHaveBeenCalledWith("user_id", "owner");
  expect(query.is).toHaveBeenCalledWith("dossier_id", null);
  expect(query.gte).toHaveBeenCalledWith("date", "2026-10-22");
  expect(query.lte).toHaveBeenCalledWith("date", "2026-11-20");
  expect(result?.a).toHaveLength(30);
  expect(result?.a[0]).toEqual({ date: "2026-10-22", incoming: 105, outgoing: 0 });
  expect(result?.a[1]).toEqual({ date: "2026-10-23", incoming: 0, outgoing: 0 });
  expect(result?.a.at(-1)).toEqual({ date: "2026-11-20", incoming: 0, outgoing: 25 });
  expect(result?.b.at(-1)).toEqual({ date: "2026-11-20", incoming: 10, outgoing: 0 });
});
