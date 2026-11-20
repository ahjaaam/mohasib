import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = new PGlite();
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [owner, company, firstSource, secondSource, period] = [1, 2, 3, 4, 5].map(uuid);

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''fixture.actor'',true),'''')::uuid';
    create function member_has_permission(text,text,uuid,uuid) returns bool language sql stable as 'select auth.uid() = $3';
    create table app_schema_version(singleton bool primary key, version int, applied_at timestamptz);
    create table companies(id uuid primary key, user_id uuid, accounting_settings jsonb, tva_tax_point text not null default 'cash');
    create table dossiers(id uuid primary key, fiduciaire_user_id uuid, accounting_settings jsonb, tva_tax_point text not null default 'cash');
    create table dossier_ecritures(id uuid primary key);
    create table bulletins_paie(id uuid primary key,company_id uuid,dossier_id uuid);
    create table avoirs_fournisseurs(id uuid primary key,source_receipt_id uuid,linked_receipt_id uuid);
    create table receipts(id uuid primary key,ocr_data jsonb);
    create type transaction_type as enum ('income','expense');
    create table transactions(
      id uuid primary key default gen_random_uuid(), user_id uuid, dossier_id uuid, type transaction_type,
      description text, amount numeric(12,2), date date, category text, currency text, source text,
      bank_reference text, statement_account_key text, statement_balance_after numeric(15,2), workflow_status text
    );
    create table accounting_periods(
      id uuid primary key, company_id uuid, dossier_id uuid, mois int, annee int, is_locked bool,
      is_unlocked bool, unlocked_by uuid, unlocked_at timestamptz, unlock_reason text
    );
    create table audit_logs(user_id uuid,company_id uuid,dossier_id uuid, action text, entity_type text, entity_id uuid,new_values jsonb);
    create table accounting_booking_batches(company_id uuid, dossier_id uuid, source_type text, source_id uuid,
      unique nulls not distinct (company_id,dossier_id,source_type,source_id));
    create table ecritures_comptables(
      id uuid primary key default gen_random_uuid(), company_id uuid, dossier_id uuid, numero_piece text,
      date_ecriture date, journal text, compte text, compte_label text, debit numeric(15,2), credit numeric(15,2),
      libelle text, source_type text, source_id uuid, is_validated bool default false
    );
    create table invoices(id uuid primary key, user_id uuid, dossier_id uuid, invoice_type text, status text,
      issue_date date, currency text, subtotal numeric, discount_amount numeric);
    create table invoice_payments(company_id uuid,dossier_id uuid,montant numeric,date_paiement date,
      invoice_id uuid,inbox_item_id uuid,allocation_status text,transaction_id uuid);
  `);
  for (const migration of [
    "155_verified_bank_import", "156_exact_journal_balancing", "157_financial_period_guards", "158_pilot_financial_snapshots",
    "159_pilot_tax_policy_and_legacy_freeze",
    "161_pilot_ledger_reversals",
  ]) await db.exec(await readFile(`supabase/migrations/${migration}.sql`, "utf8"));
  await db.query("insert into auth.users values ($1)", [owner]);
  await db.query("select set_config('fixture.actor',$1,false)", [owner]);
  await db.query(`insert into companies(id,user_id,accounting_settings,pilot_go_live_date)
    values ($1,$2,'{"roundingDebitAccount":"6588","roundingCreditAccount":"7588"}','2026-01-01')`, [company, owner]);
}, 15_000);

afterAll(async () => db.close());

it("atomically blocks a statement mismatch and replays identical imports", async () => {
  const rows = JSON.stringify([
    { date: "2026-02-01", description: "Entrée", amount: 250 },
    { date: "2026-02-02", description: "Sortie", amount: -80 },
  ]);
  const commit = (closing: number) => db.query<{ result: Record<string, unknown> }>(`
    select commit_verified_bank_statement($1,null,$2,1000,$3,'2026-02-28',null,'Correction',$4::jsonb) as result
  `, [owner, "1".repeat(64), closing, rows]);
  await expect(commit(1210)).rejects.toThrow("bank_import_balance_mismatch");
  expect((await db.query("select count(*)::int as count from transactions")).rows).toEqual([{ count: 0 }]);
  expect((await commit(1170)).rows[0].result).toMatchObject({ row_count: 2, replayed: false });
  expect((await commit(1170)).rows[0].result).toMatchObject({ row_count: 2, replayed: true });
  expect((await db.query("select type, amount::int from transactions order by date")).rows)
    .toEqual([{ type: "income", amount: 250 }, { type: "expense", amount: 80 }]);
});

function book(source: string, amounts: Array<[number, number, string]>, date = "2026-03-05") {
  const entries = amounts.map(([debit, credit, compte]) => ({
    debit, credit, compte, journal: "VT", date_ecriture: date, source_id: source, source_type: "invoice",
  }));
  return db.query("select book_accounting_entries($1,null,'invoice',$2,$3::jsonb)", [company, source, JSON.stringify(entries)]);
}

it("rejects an unbalanced cent and stores an explicit residual only for exact input balance", async () => {
  await expect(book(firstSource, [[100, 0, "3421"], [0, 99.99, "7111"]]))
    .rejects.toThrow("accounting_booking_unbalanced");
  await book(firstSource, [[0.004, 0, "3421"], [0.004, 0, "3421"], [0, 0.008, "7111"]]);
  expect((await db.query(`select (sum(debit)-sum(credit))::text as balance,
    max(compte) filter (where is_rounding_residual) as residual from ecritures_comptables where source_id=$1`, [firstSource])).rows)
    .toEqual([{ balance: "0.00", residual: "6588" }]);
});

it("blocks ledger, settlement and movement writes until the owner reopens with an audit reason", async () => {
  await db.query("insert into accounting_periods values ($1,$2,null,4,2026,true,false,null,null,null)", [period, company]);
  await expect(book(secondSource, [[100, 0, "3421"], [0, 100, "7111"]], "2026-04-05")).rejects.toThrow("period_locked");
  await expect(db.query("insert into invoice_payments(company_id,date_paiement) values ($1,'2026-04-05')", [company]))
    .rejects.toThrow("period_locked");
  await expect(db.query("insert into transactions(user_id,date) values ($1,'2026-04-05')", [owner]))
    .rejects.toThrow("period_locked");
  await db.query("select set_config('fixture.actor',$1,false)", [uuid(100)]);
  await expect(db.query("select reopen_accounting_period($1,'Motif')", [period])).rejects.toThrow("period_reopen_forbidden");
  await db.query("select set_config('fixture.actor',$1,false)", [owner]);
  await expect(db.query("select reopen_accounting_period($1,'  ')", [period])).rejects.toThrow("period_reopen_reason_required");
  await db.query("select reopen_accounting_period($1,'Correction justifiée')", [period]);
  await book(secondSource, [[100, 0, "3421"], [0, 100, "7111"]], "2026-04-05");
  expect((await db.query("select count(*)::int as count from audit_logs where action='REOPEN_ACCOUNTING_PERIOD'")).rows)
    .toEqual([{ count: 1 }]);
});

it("ties the golden billing and ledger metrics to one cutover-aware snapshot", async () => {
  // Hand-computed oracle. 1,000 gross − 100 discount − 200 credit = 700 net.
  // 750 posted to account 7111 − 100 reversal on account 7121 = 650 posted.
  await db.query(`insert into invoices values
    ($1,$7,null,'facture','sent','2026-05-01','MAD',1000,100),
    ($2,$7,null,'avoir_client','sent','2026-05-01','MAD',200,0),
    ($3,$7,null,'devis','sent','2026-05-01','MAD',300,0),
    ($4,$7,null,'facture','draft','2026-05-01','MAD',400,0),
    ($5,$7,null,'facture','sent','2026-05-01','EUR',500,0),
    ($6,$7,null,'facture','sent','2025-12-31','MAD',600,0)`,
  [uuid(11),uuid(12),uuid(13),uuid(14),uuid(15),uuid(16),owner]);
  await book(uuid(17), [[750, 0, "3421"], [0, 750, "7111"]], "2026-05-01");
  await book(uuid(18), [[100, 0, "7121"], [0, 100, "3421"]], "2026-05-01");
  await db.query("insert into accounting_booking_batches(company_id,source_type,source_id) values($1,'invoice',$2)",
    [company, uuid(19)]);
  await db.query(`insert into ecritures_comptables(company_id,date_ecriture,journal,compte,debit,credit,source_type,source_id,is_validated)
    values ($1,'2026-05-01','VT','7111',0,999,'invoice',$2,false),
      ($1,'2026-05-01','VT','3421',999,0,'invoice',$2,false)`, [company, uuid(19)]);
  const result = await db.query<{ snapshot: Record<string, unknown> }>(
    "select pilot_financial_snapshot($1,null,'2026-05-01','2026-06-01','__summary__') as snapshot", [company],
  );
  expect(result.rows[0].snapshot).toMatchObject({
    goLiveDate: "2026-01-01", rowCount: 4, rows: null,
    days: [{ date: "2026-05-01", billed: 700, revenue: 650, documents: 2, foreignDocuments: 1, entries: 4 }],
  });
  expect(result.rows[0].snapshot.asOf).toEqual(expect.any(String));
  await db.query("select set_config('fixture.actor',$1,false)", [uuid(100)]);
  const inaccessible = await db.query("select pilot_financial_snapshot($1,null,'2026-05-01','2026-06-01') as snapshot", [company]);
  expect(inaccessible.rows).toEqual([{ snapshot: null }]);
  await db.query("select set_config('fixture.actor',$1,false)", [owner]);
});

it("keeps the tax point pending and retains dated rate versions", async () => {
  await db.query("select save_pilot_tax_policy($1,null,'rate_bucket','2026-01-01','standard','2026-01-01',20)", [company]);
  await db.query("select save_pilot_tax_policy($1,null,'rate_bucket','2026-01-01','standard','2026-07-01',19)", [company]);
  expect((await db.query("select tax_point,rounding_policy,accountant_confirmed_at from company_tax_policies")).rows)
    .toEqual([{ tax_point: null, rounding_policy: "rate_bucket", accountant_confirmed_at: null }]);
  expect((await db.query("select valid_from::text,rate::int from company_vat_rates order by valid_from")).rows)
    .toEqual([{ valid_from: "2026-01-01", rate: 20 }, { valid_from: "2026-07-01", rate: 19 }]);
});

it("keeps the original immutable and posts one audited reversal in an open later period", async () => {
  const original = uuid(30);
  const request = uuid(31);
  await book(original, [[160, 0, "3421"], [0, 160, "7111"]], "2026-03-15");
  await db.query("insert into accounting_periods values ($1,$2,null,3,2026,true,false,null,null,null)", [uuid(32),company]);
  const reverse = (id: string, date: string) => db.query(
    "select reverse_pilot_booking($1,$2,null,'invoice',$3,$4,'Contrepassation') as id", [id,company,original,date]);
  await expect(reverse(request,"2026-03-16")).rejects.toThrow("period_locked");
  await expect(db.query("update ecritures_comptables set libelle='modifié' where source_id=$1", [original]))
    .rejects.toThrow(/period_locked|posted_ledger_requires_reversal/);
  await expect(db.query("update companies set pilot_go_live_date=null where id=$1", [company]))
    .rejects.toThrow("pilot_go_live_cannot_change_after_posting");
  expect((await reverse(request,"2026-06-02")).rows).toEqual([{ id: request }]);
  expect((await reverse(request,"2026-06-02")).rows).toEqual([{ id: request }]);
  await expect(reverse(uuid(33),"2026-06-02")).rejects.toThrow();
  expect((await db.query(`select compte,debit::text,credit::text from ecritures_comptables
    where source_id=$1 order by compte`, [request])).rows).toEqual([
    { compte: "3421", debit: "0.00", credit: "160.00" },
    { compte: "7111", debit: "160.00", credit: "0.00" },
  ]);
});

it("preserves existing payroll posting with exact batch balance", async () => {
  const bulletin = uuid(40);
  await db.query("insert into bulletins_paie values($1,$2,null)", [bulletin,company]);
  const postPayroll = (source: string, credit: number) => db.query(
    `insert into ecritures_comptables(company_id,date_ecriture,journal,compte,debit,credit,source_type,source_id,is_validated)
     values ($1,'2026-06-08','OD','6171',100,0,'salary_accrual',$2,true),
        ($1,'2026-06-08','OD','4432',0,$3,'salary_accrual',$2,true)`, [company,source,credit]);
  await expect(postPayroll(uuid(41),100)).rejects.toThrow("accounting_booking_batch_required");
  await expect(postPayroll(bulletin,99.99)).rejects.toThrow("accounting_booking_unbalanced");
  await expect(postPayroll(bulletin,100)).resolves.toMatchObject({ affectedRows: 2 });
});
