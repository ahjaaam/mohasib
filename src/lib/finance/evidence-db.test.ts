import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { calculateFinanceReport, type FinanceEvidence } from "./report";

const db = new PGlite();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [owner, company, otherOwner, otherCompany, receipt, duplicate, invoice] = [1, 2, 3, 4, 5, 6, 7].map(id);

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as
      'select nullif(current_setting(''test.actor'',true),'''')::uuid';
    create function auth.role() returns text language sql stable as
      'select current_setting(''test.role'',true)';
    create table app_schema_version(singleton bool primary key,version int,applied_at timestamptz);
    create table companies(id uuid primary key,user_id uuid,accounting_settings jsonb,pilot_go_live_date date);
    create table dossiers(id uuid primary key,fiduciaire_user_id uuid,accounting_settings jsonb);
    create table invoices(id uuid primary key,user_id uuid,dossier_id uuid,issue_date date,due_date date,subtotal numeric,
      tax_amount numeric,total numeric,discount_amount numeric,invoice_type text,linked_invoice_id uuid,client_id uuid,currency text,status text);
    create table ecritures_comptables(id uuid primary key,company_id uuid,dossier_id uuid,date_ecriture date,
      source_type text,source_id uuid,compte text,debit numeric,credit numeric,is_validated bool,created_at timestamptz default now());
    create table receipts(id uuid primary key,user_id uuid,dossier_id uuid,ocr_data jsonb,status text,document_area text,storage_path text,created_at timestamptz default now());
    create table transactions(id uuid primary key,user_id uuid,dossier_id uuid,date date,type text,category text,source text,amount numeric,
      currency text,statement_account_key text);
    create table invoice_payments(id uuid primary key,date_paiement date,montant numeric,invoice_id uuid,inbox_item_id uuid,
      payment_type text,allocation_status text,company_id uuid,dossier_id uuid,created_at timestamptz default now());
    create table bank_statement_imports(id uuid primary key,owner_id uuid,dossier_id uuid,closing_date date,account_key text,
      opening_balance numeric,closing_balance numeric,created_at timestamptz,rows jsonb);
    create table customer_collections(id uuid primary key,invoice_id uuid,payment_date date,unallocated_credit numeric);
    create table customer_refunds(id uuid primary key,invoice_id uuid,refund_date date,amount numeric);
    create table avoirs_fournisseurs(id uuid primary key,linked_receipt_id uuid,user_id uuid,dossier_id uuid,date date,total numeric,statut text);
    create table accounting_periods(id uuid primary key,company_id uuid,dossier_id uuid,annee int,mois int,
      is_locked bool,is_unlocked bool,locked_at timestamptz);
    create table accounting_booking_batches(company_id uuid,dossier_id uuid,source_type text,source_id uuid);
    create function guard_financial_period_write() returns trigger language plpgsql as 'begin return new; end';
  `);
  for (const name of ["162_numbers_trust_evidence", "163_purchase_evidence_gates", "164_numbers_trust_write_guards"]) {
    const sql = await readFile(`supabase/migrations/${name}.sql`, "utf8");
    await db.exec(sql);
    await db.exec(sql);
  }
  await db.query("select set_config('test.actor',$1,false)", [owner]);
  await db.query("insert into companies values ($1,$2,'{}','2026-01-01'),($3,$4,'{}','2026-01-01')",
    [company, owner, otherCompany, otherOwner]);
});
afterAll(async () => { await db.close(); });

it("selects one scoped snapshot for an owner or service role and hides draft, cancelled and foreign-scope evidence", async () => {
  await db.query(`insert into invoices(id,user_id,issue_date,subtotal,tax_amount,total,invoice_type,currency,status)
    values($1,$2,'2026-03-01',100.10,20.02,120.12,'facture','MAD','draft'),
      ($3,$2,'2026-03-01',300,60,360,'facture','MAD','draft'),
      ($4,$2,'2026-03-01',500,100,600,'facture','MAD','cancelled'),
      ($5,$6,'2026-03-01',90,18,108,'facture','MAD','draft')`,
    [invoice, owner, id(8), id(9), id(10), otherOwner]);
  await db.query(`insert into ecritures_comptables values ($1,$2,null,'2026-03-01','invoice',$3,'7111',0,100.10,true),
    ($4,$2,null,'2026-03-01','invoice',$3,'7111',0,99,false)`, [id(15), company, invoice, id(16)]);
  await expect(db.query("update invoices set status='sent' where id=$1", [invoice])).rejects.toThrow("issued_document_booking_required");
  await db.query("insert into accounting_booking_batches values($1,null,'invoice',$2),($3,null,'invoice',$4)", [company,invoice,otherCompany,id(10)]);
  await expect(db.query("update invoices set status='sent' where id=$1", [id(10)])).rejects.toThrow("issued_document_posting_required");
  await db.query("insert into ecritures_comptables values($1,$2,null,'2026-03-01','invoice',$3,'7111',0,90,true)", [id(18),otherCompany,id(10)]);
  await db.query("update invoices set status='sent' where id in ($1,$2)", [invoice,id(10)]);
  await expect(db.query("update invoices set status='cancelled' where id=$1", [invoice])).rejects.toThrow("issued_document_requires_credit_note");
  await expect(db.query("delete from invoices where id=$1", [invoice])).rejects.toThrow("issued_document_requires_credit_note");
  await expect(db.query("update invoices set linked_invoice_id=$2 where id=$1", [invoice,id(8)])).rejects.toThrow("issued_document_scope_immutable");
  await expect(db.query("insert into ecritures_comptables values($1,$2,null,'2026-03-01','manual',null,'7111',1,2,true)", [id(19),company]))
    .rejects.toThrow("numbers_trust_line_amounts");
  await db.query("insert into invoice_payments values($1,'2026-03-31',10.01,$2,null,'encaissement','confirmed')", [id(17), invoice]);
  const read = (scope: string) => db.query<{ result: FinanceEvidence | null }>(
    "select finance_trust_evidence($1,null,'2026-03-01','2026-04-01') as result", [scope],
  );
  const snapshot = (await read(company)).rows[0].result!;
  const calc = calculateFinanceReport(snapshot);
  expect(calc.totals).toMatchObject({ billedHt: "100.10", ledgerRevenue: "100.10", receivables: "110.11" });
  expect(calc.discrepancies).toEqual([]);
  expect((await read(otherCompany)).rows[0].result).toBeNull();
  await db.exec("select set_config('test.role','service_role',false)");
  expect((await read(otherCompany)).rows[0].result?.invoices).toHaveLength(1);
  await db.exec("select set_config('test.role','authenticated',false)");
});

it("blocks unmatched accounting proof and duplicate SHA-256, and records a named correction atomically", async () => {
  const raw = { amount_ht: 100, tva_amount: 20, amount_ttc: 120.01, date: "2026-02-30", vendor: "Fournisseur", receipt_number: "A1", document_type: "invoice" };
  const clean = { ...raw, date: "2026-02-20", amount_ttc: 120, evidence_sha256: "a".repeat(64) };
  await db.query("insert into receipts values($1,$2,null,$4,'pending','purchase','first'),($3,$2,null,$4,'pending','purchase','second')",
    [receipt, owner, duplicate, JSON.stringify(raw)]);
  const approve = (target: string, data: Record<string, unknown>) =>
    db.query("update receipts set status='matched',ocr_data=$2 where id=$1 returning ocr_data", [target, JSON.stringify(data)]);
  await expect(approve(receipt, clean)).rejects.toThrow("purchase_booking_evidence_required");
  await db.query("insert into accounting_booking_batches values($1,null,'purchase',$2),($1,null,'purchase',$3)",
    [company, receipt, duplicate]);
  await expect(approve(receipt, clean)).rejects.toThrow("purchase_approval_reason_required");
  await expect(approve(receipt, { ...clean, amount_ttc: 120.01, evidence_override_reason: "Vérifié sur pièce" }))
    .rejects.toThrow("purchase_approval_totals_invalid");
  await expect(approve(receipt, { ...clean, evidence_override_reason: "Vérifié sur pièce" }))
    .rejects.toThrow("purchase_approval_hash_required");
  const attest = (target: string, path: string) =>
    db.query("select attest_purchase_file($1,$2,$3)", [target,path,clean.evidence_sha256]);
  await expect(attest(receipt, "first")).rejects.toThrow("purchase_approval_hash_forbidden");
  await db.exec("select set_config('test.role','service_role',false)");
  await expect(attest(receipt, "second")).rejects.toThrow("purchase_approval_file_changed");
  await attest(receipt, "first");
  await attest(duplicate, "second");
  await db.exec("select set_config('test.role','authenticated',false)");
  const accepted = await approve(receipt, { ...clean, evidence_override_reason: "Vérifié sur pièce" });
  expect(accepted.rows[0]).toMatchObject({ ocr_data: {
    evidence_override_actor: owner, evidence_override_reason: "Vérifié sur pièce", evidence_override_at: expect.any(String),
  } });
  await expect(db.query("update receipts set ocr_data=jsonb_set(ocr_data,'{amount_ttc}','119') where id=$1", [receipt]))
    .rejects.toThrow("approved_purchase_requires_credit_note");
  await expect(db.query(`update receipts set ocr_data=ocr_data || '{"montant_paye": 30}' where id=$1`, [receipt]))
    .resolves.toMatchObject({ affectedRows: 1 });
  await expect(approve(duplicate, { ...clean, receipt_number: "B1", evidence_override_reason: "Vérifié sur pièce" }))
    .rejects.toThrow("purchase_duplicate_file");
});


it("runs historical preflight read-only and returns existing imbalance candidates", async () => {
  const script = await readFile("scripts/numbers-trust-preflight.sql", "utf8");
  const results = await db.exec(script);
  const rows = results.flatMap(result => result.rows);
  expect(rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ source_id: invoice, residual_mad: "-100.10" }),
  ]));
  expect((await db.query("select count(*)::int as count from invoices where id=$1", [invoice])).rows)
    .toEqual([{ count: 1 }]);
});

it("reads booked supplier credits and uses the correct period date on both table layouts", async () => {
  const creditNote = id(20);
  const unbooked = id(21);
  const evidenceSql = await readFile("supabase/migrations/162_numbers_trust_evidence.sql", "utf8");
  const guardSql = await readFile("supabase/migrations/164_numbers_trust_write_guards.sql", "utf8");
  await db.exec("begin");
  try {
    await db.query(`insert into avoirs_fournisseurs(id,linked_receipt_id,user_id,date,total,statut)
      values($1,$3,$4,'2026-02-21',15.20,'comptabilise'),($2,$3,$4,'2026-02-22',20,'brouillon')`,
    [creditNote, unbooked, receipt, owner]);

    const readCredits = async () => (await db.query<{ credits: FinanceEvidence["supplierCredits"] }>(
      "select finance_trust_evidence($1,null,'2026-02-01','2026-03-01')->'supplierCredits' as credits", [company],
    )).rows[0].credits;
    const expected = [{ id: creditNote, documentId: receipt, date: "2026-02-21", amount: "15.20" }];
    expect(await readCredits()).toEqual(expected);

    await db.exec(`alter table avoirs_fournisseurs rename column date to date_avoir;
      alter table avoirs_fournisseurs rename column total to montant_ttc;
      alter table avoirs_fournisseurs add column is_booked boolean;
      update avoirs_fournisseurs set is_booked = (statut = 'comptabilise');
      alter table avoirs_fournisseurs drop column statut;`);
    await db.exec(evidenceSql);
    await db.exec(guardSql);
    expect(await readCredits()).toEqual(expected);
    const trigger = await db.query<{ definition: string }>(`select pg_get_triggerdef(oid) as definition
      from pg_trigger where tgname = 'guard_numbers_trust_supplier_credit_period'`);
    expect(trigger.rows[0].definition).toContain("guard_financial_period_write('date_avoir')");
  } finally {
    await db.exec("rollback");
  }
});
