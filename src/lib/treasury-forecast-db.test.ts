import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("preserves existing bank accounts and enforces workspace isolation for forecast rows", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role service_role bypassrls;
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create table companies(id uuid primary key, user_id uuid);
      create table dossiers(id uuid primary key, fiduciaire_user_id uuid);
      create table app_schema_version(singleton boolean primary key, version integer, applied_at timestamptz);
      create function member_has_permission(text,text,uuid,uuid default null)
        returns boolean language sql as 'select false';
    `);
    await db.exec(await readFile("supabase/migrations/088_treasury_planning.sql", "utf8"));
    const company = randomUUID();
    const other = randomUUID();
    const account = randomUUID();
    await db.query("insert into companies(id) values ($1), ($2)", [company, other]);
    await db.query("insert into treasury_accounts(id, company_id, name, current_balance) values ($1, $2, 'Bank', -20.12)",
      [account, company]);
    await db.exec(await readFile("supabase/migrations/146_treasury_cash_forecast.sql", "utf8"));
    expect((await db.query("select current_balance::text, balance_as_of from treasury_accounts")).rows)
      .toEqual([{ current_balance: "-20.12", balance_as_of: null }]);

    const id = randomUUID();
    const insert = `insert into treasury_expected_movements(id, company_id, account_id, label, expected_on, direction, amount)
      values ($1, $2, $3, 'Invoice', '2026-11-16', 'in', $4)`;
    await expect(db.query(insert, [id, other, account, 10])).rejects.toThrow("foreign key");
    await expect(db.query(insert, [id, company, account, -1])).rejects.toThrow("check constraint");
    await expect(db.query(insert, [id, company, account, "NaN"])).rejects.toThrow("check constraint");
    await db.exec("set role service_role");
    await db.query(insert, [id, company, account, 10.12]);
    await db.query("update treasury_expected_movements set removed_at = now() where id = $1", [id]);
    expect((await db.query("select id from treasury_expected_movements where removed_at is null")).rows).toEqual([]);
    await db.exec("set role authenticated");
    await expect(db.query("select * from treasury_expected_movements")).rejects.toThrow("permission denied");
  } finally {
    await db.close();
  }
});

it("updates the same forecast account from the last archived statement and isolates companies", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role service_role bypassrls;
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql as 'select null::uuid';
      create table auth.users(id uuid primary key);
      create table companies(id uuid primary key, user_id uuid);
      create table dossiers(id uuid primary key, fiduciaire_user_id uuid);
      create table app_schema_version(singleton boolean primary key, version integer, applied_at timestamptz);
      create function member_has_permission(text,text,uuid,uuid default null)
        returns boolean language sql as 'select false';
    `);
    for (const migration of ["004_company_documents", "088_treasury_planning"]) {
      await db.exec(await readFile(`supabase/migrations/${migration}.sql`, "utf8"));
    }
    await db.exec("alter table company_documents add column dossier_id uuid");
    await db.exec(await readFile("supabase/migrations/146_treasury_cash_forecast.sql", "utf8"));
    await db.exec(await readFile("supabase/migrations/147_statement_treasury_balances.sql", "utf8"));
    const company = randomUUID();
    const other = randomUUID();
    const owner = randomUUID();
    await db.query("insert into auth.users(id) values ($1)", [owner]);
    await db.query("insert into companies(id) values ($1), ($2)", [company, other]);
    await db.exec("grant select, insert, update on treasury_accounts, company_documents to service_role");
    await db.exec("set role service_role");

    async function archive(companyId: string, closingBalance: number, importedOn: string) {
      const statement = {
        companyId, closingBalance, accountKey: "account", accountName: "Compte •••• 1234",
        bankName: "Bank", currency: "MAD", closingDate: "2026-11-01",
      };
      await db.query(`insert into company_documents(user_id, name, document_category, treasury_statement, created_at)
        values ($1, 'Statement', 'Relevé bancaire', $2, $3)`, [owner, statement, importedOn]);
    }
    async function getBalance(companyId: string) {
      return (await db.query("select id, balance_as_of, current_balance::text from treasury_accounts where company_id = $1",
        [companyId])).rows;
    }

    await archive(company, 100, "2026-11-02T12:00Z");
    const [first] = await getBalance(company);
    await archive(company, -20.25, "2026-11-04T12:00Z");
    await archive(company, 50, "2026-11-03T12:00Z");
    await archive(other, 0, "2026-11-05T12:00Z");
    await db.query("insert into company_documents(user_id, name, document_category) values ($1, 'Regular archive', 'Relevé bancaire')", [owner]);
    expect(await getBalance(company)).toEqual([{ ...first as object, current_balance: "-20.25" }]);
    expect(await getBalance(other)).toMatchObject([{ current_balance: "0.00" }]);
  } finally {
    await db.close();
  }
});
