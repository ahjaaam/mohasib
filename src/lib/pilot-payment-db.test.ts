import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("caps cash allocation after credits, preserves the excess and makes retries replay-safe", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        'select nullif(current_setting(''fixture.actor'',true),'''')::uuid';
      create function member_has_permission(text, text, uuid, uuid)
        returns boolean language sql stable as 'select auth.uid() = $3';
      create type invoice_status as enum ('draft','sent','paid','overdue','partiellement_payee','cancelled');
      create table companies(id uuid primary key, user_id uuid, created_at timestamptz);
      create table accounting_periods(mois int, annee int, is_locked bool, is_unlocked bool, company_id uuid, dossier_id uuid);
      create table audit_logs(user_id uuid, company_id uuid, dossier_id uuid, action text, entity_type text, entity_id uuid, new_values jsonb);
      create function assert_financial_period_open(uuid,uuid,date) returns void language plpgsql as 'begin return; end';
      create table app_schema_version(singleton bool primary key, version int, applied_at timestamptz);
      create table invoices(
        id uuid primary key, user_id uuid not null, dossier_id uuid, client_id uuid, currency text,
        issue_date date, invoice_type text, status invoice_status, total numeric,
        linked_invoice_id uuid, montant_recu numeric, montant_paye numeric, reste_a_payer numeric,
        payment_method text, payment_reference text, paiements jsonb
      );
      create table transactions(
        id uuid primary key, user_id uuid, dossier_id uuid, type text, amount numeric, date date,
        bank_reference text, reference text, description text, bank_line_id uuid, payment_method text,
        workflow_status text, currency text
      );
      create table receipts(id uuid primary key, user_id uuid, dossier_id uuid, ocr_data jsonb);
      create table invoice_payments(
        id uuid primary key default gen_random_uuid(), invoice_id uuid, inbox_item_id uuid,
        company_id uuid, dossier_id uuid, montant numeric(12,2), date_paiement date,
        mode_paiement text, reference text, notes text, payment_type text, transaction_id uuid,
        bank_line_id uuid, allocation_status text, match_confidence numeric, match_method text,
        match_evidence jsonb, confirmed_by uuid, confirmed_at timestamptz, request_id uuid unique
      );
      create function record_invoice_payment(uuid,numeric,date,text,text,text)
        returns jsonb language sql as 'select null::jsonb';
      create function confirm_payment_allocations(uuid,jsonb,text)
        returns jsonb language sql as 'select null::jsonb';
    `);
    for (const migration of ["152_credit_aware_customer_payments", "153_idempotent_payment_allocations", "160_record_customer_refunds"]) {
      await db.exec(await readFile(`supabase/migrations/${migration}.sql`, "utf8"));
    }
    await db.exec(`
      create trigger payment_evidence before update on invoices
        for each row execute function require_invoice_payment_evidence();
    `);

    const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
    const [owner, company, client, invoice, credit, bank, manualRequest, bankRequest, rejected, foreignInvoice, otherInvoice] =
      Array.from({ length: 11 }, (_, index) => id(index + 1));
    await db.query("insert into auth.users values ($1)", [owner]);
    await db.query("select set_config('fixture.actor', $1, false)", [owner]);
    await db.query("insert into companies(id,user_id) values ($1,$2)", [company, owner]);
    await db.query(`insert into invoices(id,user_id,client_id,currency,issue_date,invoice_type,status,total,linked_invoice_id)
      values ($1,$2,$3,'MAD','2026-01-01','facture','sent',1000,null),
      ($4,$2,$3,'MAD','2026-01-01','avoir_client','sent',400,$1),
      ($5,$2,$3,'EUR','2026-01-01','facture','sent',100,null),
      ($6,$2,$3,'MAD','2026-01-01','facture','sent',100,null)`,
    [invoice, owner, client, credit, foreignInvoice, otherInvoice]);
    await db.query(`insert into transactions(id,user_id,type,amount,date,workflow_status,currency)
      values ($1,$2,'income',1000,'2026-01-02','imported','MAD')`, [bank, owner]);

    const allocate = (request: string, amount: number) => db.query<{ result: Record<string, unknown> }>(
      "select confirm_payment_allocations($1,$2::jsonb,'manual',$3) as result",
      [bank, JSON.stringify([
        { document_type: "client_invoice", document_id: invoice, amount },
        { document_type: "client_invoice", document_id: otherInvoice, amount: 25 },
      ]), request],
    );
    await expect(allocate(rejected, 600.01)).rejects.toThrow("allocation_exceeds_document");
    const bankResult = await allocate(bankRequest, 100);
    expect(bankResult.rows[0].result.allocated_total).toBe(125);
    expect((await allocate(bankRequest, 100)).rows[0].result.replayed).toBe(true);
    await expect(allocate(bankRequest, 99)).rejects.toThrow("payment_request_conflict");

    const collect = (request: string, amount: number, target = invoice) => db.query<{ result: Record<string, unknown> }>(
      "select record_customer_collection($1,$2,$3,'2026-01-05','Virement',null,null) as result",
      [request, target, amount],
    );
    const first = (await collect(manualRequest, 800)).rows[0].result;
    expect(first).toMatchObject({
      received: 800,
      unallocated_credit: 300,
      payment: { montant: 500 },
      invoice: { montant_recu: 600, reste_a_payer: 0, status: "paid" },
    });
    expect((await collect(manualRequest, 800)).rows[0].result).toEqual({ ...first, replayed: true });
    await expect(collect(manualRequest, 801)).rejects.toThrow("payment_request_conflict");
    await expect(collect(id(20), 1, foreignInvoice)).rejects.toThrow("payment_invoice_unavailable");
    await expect(db.query(`insert into invoice_payments(invoice_id,montant,date_paiement,payment_type,allocation_status)
      values ($1,0.01,'2026-01-05','encaissement','confirmed')`, [invoice]))
      .rejects.toThrow("payment_exceeds_net_balance");
    expect((await db.query("select count(*)::int as count, sum(montant)::int as amount from invoice_payments")).rows)
      .toEqual([{ count: 3, amount: 625 }]);

    await collect(id(21), 75, otherInvoice);
    const secondCredit = id(22);
    await db.query(`insert into invoices(id,user_id,client_id,currency,issue_date,invoice_type,status,total,linked_invoice_id)
      values ($1,$2,$3,'MAD','2026-01-07','avoir_client','sent',40,$4)`, [secondCredit, owner, client, otherInvoice]);
    const refund = (request: string, amount: number) => db.query<{ result: Record<string, unknown> }>(
      "select record_customer_refund($1,$2,$3,'2026-01-10','VIR-042') as result", [request, secondCredit, amount],
    );
    await expect(refund(id(23), 40.01)).rejects.toThrow("refund_exceeds_available_credit");
    expect((await refund(id(24), 40)).rows[0].result).toMatchObject({ amount: 40, replayed: false });
    expect((await refund(id(24), 40)).rows[0].result).toMatchObject({ amount: 40, replayed: true });
    expect((await db.query("select count(*)::int as count from customer_refunds")).rows).toEqual([{ count: 1 }]);
    const competingInvoice = id(25);
    const depositIds = [id(26), id(27)];
    await db.query(`insert into invoices(id,user_id,client_id,currency,issue_date,invoice_type,status,total)
      values($1,$2,$3,'MAD','2026-01-01','facture','sent',100)`, [competingInvoice, owner, client]);
    await db.query(`insert into transactions(id,user_id,type,amount,date,workflow_status,currency) values
      ($1,$3,'income',100,'2026-01-02','imported','MAD'),($2,$3,'income',100,'2026-01-02','imported','MAD')`,
    [...depositIds, owner]);
    const attempts = await Promise.allSettled(depositIds.map((depositId, index) => db.query(
      "select confirm_payment_allocations($1,$2::jsonb,'manual',$3)",
      [depositId, JSON.stringify([{ document_type: "client_invoice", document_id: competingInvoice, amount: 80 }]), id(28 + index)],
    )));
    expect(attempts.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(attempts.find(result => result.status === "rejected")).toMatchObject({
      reason: expect.objectContaining({ message: expect.stringContaining("allocation_exceeds_document") }),
    });
    expect((await db.query("select sum(montant)::text as total from invoice_payments where invoice_id=$1", [competingInvoice])).rows)
      .toEqual([{ total: "80.00" }]);
  } finally {
    await db.close();
  }
}, 15_000);
