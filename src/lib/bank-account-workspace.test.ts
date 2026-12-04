import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { bankStatementKey, belongsToBankStatement, importedBankAccountKey, importedRunningBalance } from "./bank-account-workspace";

it("keeps movements scoped to the exact import even for two statements of the same account and date", () => {
  const statement = { accountKey: "account", name: "Compte courant", bankName: null,
    currency: "MAD", closingBalance: 80, closingDate: "2026-11-30" };
  const first = { ...statement, importId: "first" };
  const second = { ...statement, importId: "second" };
  const movement = { bank_statement_import_id: "first" };
  expect(bankStatementKey(first)).not.toBe(bankStatementKey(second));
  expect(belongsToBankStatement(movement, first)).toBe(true);
  expect(belongsToBankStatement(movement, second)).toBe(false);
  expect(belongsToBankStatement({}, first)).toBe(false);
});

it("uses only explicit links for older statements and prefers a direct link over reverse links", () => {
  const statement = { accountKey: "account", name: "Compte courant", bankName: null,
    currency: "MAD", closingBalance: 80, closingDate: "2026-11-30", legacyStatementId: "legacy" };
  const line = { statement_id: "legacy" };
  const otherLine = { statement_id: "other" };
  expect(belongsToBankStatement({ bank_line: line }, statement)).toBe(true);
  expect(belongsToBankStatement({ statement_lines: [line] }, statement)).toBe(true);
  expect(belongsToBankStatement({ statement_lines: [line, otherLine] }, statement)).toBe(false);
  expect(belongsToBankStatement({ bank_line: otherLine, statement_lines: [line] }, statement)).toBe(false);
  expect(belongsToBankStatement({ bank_line: line, bank_statement_import_id: "verified" }, statement)).toBe(false);
  expect(belongsToBankStatement({}, statement)).toBe(false);
});

it("backfills only explicitly linked movements using the same account key as the importer", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table companies(id uuid primary key, user_id uuid);
      create table bank_statements(id uuid primary key, company_id uuid, user_id uuid, account_number text);
      create table bank_statement_lines(id uuid primary key, statement_id uuid, balance_after numeric, transaction_id int);
      create table transactions(id int primary key, user_id uuid, bank_line_id uuid, dossier_id uuid, source text, currency text);
      create table app_schema_version(singleton boolean primary key, version integer, applied_at timestamptz);
      insert into companies values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002');
      insert into bank_statements values (
        '00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000001', null, ' ma-0000.1234 '
      );
      insert into bank_statement_lines values (
        '00000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000003', -10.25, null
      ), (
        '00000000-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000003', 0, 4
      );
      insert into transactions values
        (1, '00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000004', null, 'bank_import', 'MAD'),
        (2, '00000000-0000-0000-0000-000000000002', null, null, 'bank_import', 'MAD'),
        (3, '00000000-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000004', null, 'bank_import', 'MAD'),
        (4, '00000000-0000-0000-0000-000000000002', null, null, 'bank_import', 'MAD');
    `);
    await db.exec(await readFile("supabase/migrations/148_transaction_statement_accounts.sql", "utf8"));
    const key = await importedBankAccountKey("ma 0000-1234", "mad");
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(await importedBankAccountKey("ma 0000-1235", "MAD")).not.toBe(key);
    expect((await db.query(`
      select id, statement_account_key as key, statement_balance_after::text as balance
      from transactions order by id
    `)).rows).toEqual([
      { id: 1, key, balance: "-10.25" },
      { id: 2, key: null, balance: null },
      { id: 3, key: null, balance: null },
      { id: 4, key, balance: "0.00" },
    ]);
  } finally {
    await db.close();
  }
});

it("preserves printed zero and negative running balances without inventing missing amounts", () => {
  expect(importedRunningBalance("−120")).toBe(-120);
  expect(importedRunningBalance("-1 200,50")).toBe(-1200.5);
  expect(importedRunningBalance(0)).toBe(0);
  expect(importedRunningBalance(null)).toBeNull();
});

it("archives statements without a balance and preserves the account name and newest closing balance", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role service_role;
      create table treasury_accounts(
        company_id uuid, statement_account_key text, name text, bank_name text, currency text,
        current_balance numeric default 0, balance_as_of date, updated_at timestamptz default now(),
        is_active boolean default true, created_by uuid, unique (company_id, statement_account_key)
      );
      create table company_documents(
        treasury_statement jsonb, dossier_id uuid, document_category text, created_at timestamptz, user_id uuid
      );
      create table app_schema_version(singleton boolean primary key, version integer, applied_at timestamptz);
    `);
    await db.exec(await readFile("supabase/migrations/151_registered_bank_accounts.sql", "utf8"));
    await db.exec(`
      create trigger record_treasury_statement
      after insert on company_documents for each row when (new.treasury_statement is not null)
      execute function record_treasury_statement();
      grant insert, select, update on company_documents, treasury_accounts to service_role;
      set role service_role;
    `);

    const companyId = "3abca2a0-4ebe-499c-97f9-9f160da8d66a";
    const accountKey = await importedBankAccountKey("123456789", "MAD");
    await db.query(`
      insert into treasury_accounts(company_id, statement_account_key, name, currency)
      values ($1, $2, 'Compte professionnel', 'MAD')
    `, [companyId, accountKey]);
    const association = { companyId, accountKey, accountName: "Compte détecté", bankName: "Banque", currency: "MAD" };
    const archive = (statement: object, date: string) => db.query(`
      insert into company_documents(treasury_statement, document_category, created_at)
      values ($1, 'Relevé bancaire', $2)
    `, [JSON.stringify(statement), date]);
    await archive(association, "2026-11-20");
    expect((await db.query("select balance_as_of from treasury_accounts")).rows).toEqual([{ balance_as_of: null }]);

    await archive({ ...association, closingDate: "2026-11-19", closingBalance: 85 }, "2026-11-20");
    await archive({ ...association, closingDate: "2026-11-02", closingBalance: 20 }, "2026-11-21");
    expect((await db.query(`
      select name, bank_name, current_balance::int as balance, balance_as_of::text as date from treasury_accounts
    `)).rows).toEqual([{ name: "Compte professionnel", bank_name: "Banque", balance: 85, date: "2026-11-19" }]);
  } finally {
    await db.close();
  }
});
