import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { calculateStatements, statementChecks, type StatementSnapshot } from "./statements";

it("reproduces both statements and account evidence from a scoped validated trial balance", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table companies(id uuid primary key, is_suspended boolean, pilot_go_live_date date, raison_sociale text);
      create table workspace_pcge_accounts(company_id uuid, code text, label text);
      create table app_schema_version(singleton boolean primary key, version int, applied_at timestamptz);
      create table ecritures_comptables(
        id int generated always as identity primary key, company_id uuid, dossier_id uuid,
        date_ecriture date, journal text, numero_piece text, libelle text, compte text,
        compte_label text, debit numeric(15,2), credit numeric(15,2), is_validated boolean
      );
    `);
    const migration = readFileSync(new URL("../../../supabase/migrations/177_workspace_financial_statements.sql", import.meta.url), "utf8");
    await db.exec(migration);
    const company = "00000000-0000-4000-8000-000000000001";
    const foreign = "00000000-0000-4000-8000-000000000002";
    await db.query("insert into companies values ($1, false, '2024-01-01', 'Agence test'), ($2, false, null, 'Autre société')", [company, foreign]);
    await db.query("insert into workspace_pcge_accounts values ($1, '7124', 'Honoraires')", [company]);

    await db.query(`
      insert into ecritures_comptables(company_id,dossier_id,date_ecriture,journal,numero_piece,libelle,compte,debit,credit,is_validated)
      values
        ($1,null,'2024-01-01','AN','AN-1','Banque','5141',100,0,true),
        ($1,null,'2024-01-01','AN','AN-1','Capital','1111',0,100,true),
        ($1,null,'2025-01-01','AN','AN-2','Banque','5141',100,0,true),
        ($1,null,'2025-01-01','AN','AN-2','Capital','1111',0,100,true),
        ($1,null,'2025-02-10','VT','FAC-1','Agence','3421',120.30,0,true),
        ($1,null,'2025-02-10','VT','FAC-1','Agence','7124',0,120.30,true),
        ($1,null,'2025-02-11','AC','AC-1','Prestataire','6136',55.10,0,true),
        ($1,null,'2025-02-11','AC','AC-1','Prestataire','4411',0,55.10,true),
        ($1,null,'2025-02-12','OD','OD-1','Amortissement','6193',5.12,0,true),
        ($1,null,'2025-02-12','OD','OD-1','Amortissement','2835',0,5.12,true),
        ($1,null,'2025-02-13','OD','OD-2','Impôt','6701',8.08,0,true),
        ($1,null,'2025-02-13','OD','OD-2','Impôt','4453',0,8.08,true),
        ($1,null,'2025-02-20','VT','FAC-2','Brouillon','7124',0,90,false),
        ($1,null,'2025-09-01','VT','FAC-3','Après arrêté','7124',0,90,true),
        ($2,null,'2025-02-10','VT','FAC-4','Autre société','7124',0,90,true),
        ($1,$2,'2025-02-10','VT','FAC-5','Autre dossier','7124',0,90,true)
    `, [company, foreign]);

    const result = await db.query<{ snapshot: StatementSnapshot }>(
      "select workspace_financial_statements($1, '2025-01-01', '2025-06-30', '7124') as snapshot", [company],
    );
    const { companyName, current, evidence, previousBalance } = result.rows[0].snapshot;
    expect(companyName).toBe("Agence test");
    const report = calculateStatements(current);
    expect(report.net).toBe(BigInt(5200));
    expect(report.assets).toBe(BigInt(21518));
    expect(report.liabilities).toBe(report.assets);
    expect(report.ledgerDifference).toBe(BigInt(0));
    expect(calculateStatements(previousBalance).assets).toBe(BigInt(10000));
    expect(current.openingLines).toBe(2);
    expect(current.pendingLines).toBe(1);
    expect(current.accounts.find(account => account.code === "7124")?.label).toBe("Honoraires");
    expect(evidence.map(row => [row.piece, row.credit])).toEqual([["FAC-1", "120.30"]]);
    expect(statementChecks(current, report)).toHaveLength(1);
    await db.exec("set role authenticated");
    await expect(db.query("select workspace_financial_statements($1, '2025-01-01', '2025-06-30')", [company]))
      .rejects.toThrow(/permission denied/);
  } finally {
    await db.close();
  }
});

it("flags unmapped accounts, closing transfers and missing opening balances", () => {
  const period = {
    start: "2025-01-01", end: "2025-12-31", openingLines: 0, pendingLines: 0, partialHistory: true,
    accounts: [
      { code: "8800", label: null, debit: "12.00", credit: "12.00", lines: 2 },
      { code: "9900", label: null, debit: "20.01", credit: "0", lines: 1 },
    ],
  };
  const report = calculateStatements(period);
  expect(report.closingEntries).toBe(true);
  expect(report.ledgerDifference).toBe(BigInt(2001));
  expect(report.unmapped).toEqual(["9900"]);
  expect(statementChecks(period, report)).toHaveLength(4);
});

it("keeps a prior result carried forward in the Bilan and flags a new transfer", () => {
  const period = {
    start: "2026-01-01", end: "2026-06-30", openingLines: 2, pendingLines: 0, partialHistory: false,
    accounts: [
      { code: "5141", label: "Banque", debit: "100.00", credit: "0", lines: 1 },
      { code: "1191", label: "Résultat", debit: "0", credit: "100.00", openingNetDebit: "-100.00", lines: 1 },
    ],
  };
  const report = calculateStatements(period);
  expect(report.closingEntries).toBe(false);
  expect(report.net).toBe(BigInt(0));
  expect(report.assets).toBe(report.liabilities);

  const transferred = { ...period, accounts: [period.accounts[0], { ...period.accounts[1], credit: "120.00" }] };
  expect(calculateStatements(transferred).closingEntries).toBe(true);
});
