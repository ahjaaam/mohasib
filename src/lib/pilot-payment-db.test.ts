import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { bookAvoirClient, bookSalesInvoice } from "./accounting-engine";
import { addFinancialDays, businessDate } from "./finance/period";
import { calculateStatements, type StatementSnapshot } from "./finance/statements";

it("posts issued invoices, cash and bank settlements without overstating revenue or counting payments twice", async () => {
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
      create table companies(id uuid primary key, user_id uuid, created_at timestamptz, accounting_settings jsonb,
        raison_sociale text, is_suspended boolean, pilot_go_live_date date);
      create table dossiers(id uuid primary key, fiduciaire_user_id uuid, accounting_settings jsonb);
      create table bulletins_paie(id uuid, company_id uuid, dossier_id uuid);
      create table accounting_booking_batches(company_id uuid,dossier_id uuid,source_type text,source_id uuid,
        unique nulls not distinct(company_id,dossier_id,source_type,source_id));
      create table ecritures_comptables(
        id int generated always as identity primary key, company_id uuid,dossier_id uuid,numero_piece text,
        date_ecriture date,journal text,compte text,compte_label text,debit numeric(15,2),credit numeric(15,2),
        libelle text,source_type text,source_id uuid,is_validated boolean
      );
      create table accounting_periods(mois int, annee int, is_locked bool, is_unlocked bool, company_id uuid, dossier_id uuid);
      create table audit_logs(user_id uuid, company_id uuid, dossier_id uuid, action text, entity_type text, entity_id uuid, new_values jsonb);
      create function assert_financial_period_open(uuid,uuid,date) returns void language plpgsql as 'begin return; end';
      create table app_schema_version(singleton bool primary key, version int, applied_at timestamptz);
      create table invoices(
        id uuid primary key, user_id uuid not null, dossier_id uuid, client_id uuid, currency text,
        issue_date date, invoice_type text, status invoice_status, total numeric,
        linked_invoice_id uuid, montant_recu numeric, montant_paye numeric, reste_a_payer numeric,
        payment_method text, payment_reference text, paiements jsonb, invoice_number text, updated_at timestamptz
      );
      create table transactions(
        id uuid primary key, user_id uuid, dossier_id uuid, type text, amount numeric, date date,
        bank_reference text, reference text, description text, bank_line_id uuid, payment_method text,
        workflow_status text, currency text, invoice_id uuid, vat_status text, counterpart_account text,
        posted_by uuid, posted_at timestamptz, review_reason text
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
    const issuance = await readFile("supabase/migrations/105_invoice_accounting_lifecycle.sql", "utf8");
    await db.exec(issuance.split("-- Finalized invoices")[0]);
    const creditNoteIssuance = await readFile("supabase/migrations/108_transactional_credit_notes_supplier_payments.sql", "utf8");
    await db.exec(creditNoteIssuance.split("create or replace function public.enforce_credit_note_accounting_lifecycle")[0]);
    for (const migration of [
      "156_exact_journal_balancing", "161_pilot_ledger_reversals", "175_workspace_pcge", "177_workspace_financial_statements",
      "178_align_financial_reporting_and_issuance", "179_bank_customer_receipt_posting",
    ]) await db.exec(await readFile(`supabase/migrations/${migration}.sql`, "utf8"));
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
    const today = businessDate();
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const priorMonthEnd = addFinancialDays(`${today.slice(0, 7)}-01`, -1);
    const issueDate = priorMonthEnd < yearStart ? today : priorMonthEnd;
    const sale = id(31);
    await db.query(`insert into invoices(id,user_id,client_id,currency,issue_date,invoice_type,status,total,invoice_number,updated_at)
      values($1,$2,$3,'MAD',$4,'facture','draft',1200,'AUDIT-1','2026-01-01T00:00:00Z')`, [sale, owner, client, issueDate]);
    const postingDb = { rpc: async (name: string, args: Record<string, unknown>) => {
      expect(name).toBe("finalize_invoice_revision");
      await db.query("select finalize_invoice_revision($1,$2,$3,$4,$5,$6)",
        [args.p_company_id, args.p_dossier_id, args.p_source_type, args.p_source_id, JSON.stringify(args.p_entries), args.p_revision]);
      return { error: null };
    } };
    const issue = (revision: string) => bookSalesInvoice(postingDb, {
      id: sale, invoice_number: "AUDIT-1", issue_date: issueDate, subtotal: 1000, total: 1200, tax_amount: 200,
      items: [{ description: "Prestation", amount: 1000, tva_rate: 20 }],
    }, company, null, { salesAccount: "7131" }, { finalizeDraftInvoice: true, invoiceRevision: revision });
    await expect(issue("2025-12-31T00:00:00Z")).rejects.toThrow("invoice_revision_changed");
    expect((await db.query("select count(*)::int as count from ecritures_comptables")).rows[0]).toEqual({ count: 0 });
    await issue("2026-01-01T00:00:00Z");

    const cash = (request: string, amount: number) => db.query(
      "select record_customer_collection($1,$2,$3,$4,'Espèces',null,null) as result", [request, sale, amount, today],
    );
    await cash(id(32), 400);
    await cash(id(32), 400);
    const saleCredit = id(34);
    await db.query(`insert into invoices(id,user_id,client_id,currency,issue_date,invoice_type,status,total,invoice_number,updated_at,linked_invoice_id)
      values($1,$2,$3,'MAD',$4,'avoir_client','draft',120,'AUDIT-AV-1','2026-01-01T00:00:00Z',$5)`, [saleCredit, owner, client, today, sale]);
    await bookAvoirClient(postingDb, {
      id: saleCredit, invoice_number: "AUDIT-AV-1", issue_date: today, subtotal: 100, total: 120, tax_amount: 20,
      items: [{ description: "Avoir sur prestation", amount: 100, tva_rate: 20 }],
    }, company, null, { salesAccount: "7131" }, {
      finalizeDraftCreditNote: true, invoiceRevision: "2026-01-01T00:00:00Z",
    });
    await cash(id(33), 690);
    expect((await db.query("select status from invoices where id=$1", [sale])).rows).toEqual([{ status: "paid" }]);
    expect((await db.query(`select compte, sum(debit)::text debit, sum(credit)::text credit, count(*)::int lines
      from ecritures_comptables group by compte order by compte`)).rows).toEqual([
      { compte: "3421", debit: "1200.00", credit: "1200.00", lines: 4 },
      { compte: "4421", debit: "0.00", credit: "10.00", lines: 1 },
      { compte: "4455", debit: "20.00", credit: "200.00", lines: 2 },
      { compte: "5161", debit: "1090.00", credit: "0.00", lines: 2 },
      { compte: "7124", debit: "100.00", credit: "1000.00", lines: 2 },
    ]);
    const getPcge = async () => (await db.query<{ data: { accounts: { code: string; balance: number }[] } }>(
      "select workspace_pcge_snapshot($1) as data", [company],
    )).rows[0].data;
    const getStatements = async (until = today) => (await db.query<{ data: StatementSnapshot }>(
      "select workspace_financial_statements($1,$2,$3,'7124') as data", [company, yearStart, until],
    )).rows[0].data;
    expect((await getPcge()).accounts.find(row => row.code === "3421")?.balance).toBe(0);
    const data = await getStatements();
    const statement = calculateStatements(data.current);
    expect(statement.net).toBe(BigInt(90000));
    expect(statement.assets).toBe(BigInt(109000));
    if (issueDate < today) {
      const beforeSettlement = calculateStatements((await getStatements(issueDate)).current);
      expect(beforeSettlement.net).toBe(BigInt(100000));
      expect(beforeSettlement.assets).toBe(BigInt(120000));
      expect(beforeSettlement.accounts.find(account => account.code === "3421")?.amount).toBe(BigInt(120000));
    }
    expect(statement.liabilities).toBe(statement.assets);
    expect(data.evidence.map(row => row.piece)).toEqual(["AUDIT-1", "AUDIT-AV-1"]);
    expect((await db.query(`select count(*)::int count from ecritures_comptables where source_id=$1`, [manualRequest])).rows[0])
      .toEqual({ count: 0 });

    const receipt = id(40);
    const bankInvoices = [id(41), id(42), id(43)];
    const invoiceTotals = [600, 250, 150];
    const receivableAccounts = ["34211", "34212", "34213"];
    await db.query(`update companies set accounting_settings = '{"bankAccount":"51412"}' where id=$1`, [company]);
    for (const [index, invoiceId] of bankInvoices.entries()) {
      const number = `BANK-${index + 1}`;
      await db.query(`insert into invoices(id,user_id,client_id,currency,issue_date,invoice_type,status,total,invoice_number,updated_at)
        values($1,$2,$3,'MAD',$4,'facture','draft',$5,$6,'2026-01-01T00:00:00Z')`,
      [invoiceId, owner, client, issueDate, invoiceTotals[index], number]);
      await bookSalesInvoice(postingDb, {
        id: invoiceId, invoice_number: number, issue_date: issueDate, total: invoiceTotals[index],
        subtotal: invoiceTotals[index], tax_amount: 0,
        items: [{ description: "Prestation", amount: invoiceTotals[index], tva_rate: 0 }],
      }, company, null, { clientAccount: receivableAccounts[index] }, {
        finalizeDraftInvoice: true, invoiceRevision: "2026-01-01T00:00:00Z",
      });
    }
    const beforeBank = calculateStatements((await getStatements()).current);
    await db.query(`insert into transactions(id,user_id,type,amount,date,workflow_status,currency,counterpart_account,description)
      values ($1,$2,'income',1000,$3,'reviewed','MAD','7124','Virement groupé')`, [receipt, owner, today]);
    const bankPosting = async (preview: boolean, expected?: unknown) =>
      (await db.query<{ result: { entries: { compte: string; debit: number; credit: number }[]; suspense: number; replayed?: boolean } }>(
        "select post_bank_receipt($1,$2,null,'7124',$3,$4) as result",
        [receipt, company, preview, expected ? JSON.stringify(expected) : null],
      )).rows[0].result;
    const bankMatch = (request: string, allocations: { document_id: string; amount: number }[]) => db.query(
      "select confirm_payment_allocations($1,$2::jsonb,'manual',$3)",
      [receipt, JSON.stringify(allocations.map(allocation => ({ ...allocation, document_type: "client_invoice" }))), request],
    );
    const stalePreview = await bankPosting(true);
    await db.exec("grant usage on schema public to authenticated; grant select, update on transactions to authenticated; grant insert on ecritures_comptables to authenticated");
    await db.exec("set role authenticated");
    await expect(db.query("update transactions set workflow_status='posted' where id=$1", [receipt]))
      .rejects.toThrow("bank_receipt_posting_required");
    await expect(db.query("insert into ecritures_comptables(source_type,source_id) values ('bank',$1)", [receipt]))
      .rejects.toThrow("bank_receipt_posting_required");
    await db.exec("reset role");
    await bankMatch(id(44), bankInvoices.slice(0, 2).map((document_id, index) => ({ document_id, amount: invoiceTotals[index] })));
    await expect(bankPosting(false, stalePreview.entries)).rejects.toThrow("bank_receipt_preview_changed");
    expect((await db.query("select workflow_status from transactions where id=$1", [receipt])).rows).toEqual([{ workflow_status: "reviewed" }]);
    expect((await db.query("select count(*)::int as count from ecritures_comptables where source_id=$1", [receipt])).rows).toEqual([{ count: 0 }]);
    const receiptPreview = await bankPosting(true);
    expect(receiptPreview.suspense).toBe(150);
    expect(receiptPreview.entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ compte: "51412", debit: 1000, credit: 0 }),
      expect.objectContaining({ compte: "34211", debit: 0, credit: 600 }),
      expect.objectContaining({ compte: "34212", debit: 0, credit: 250 }),
      expect.objectContaining({ compte: "4497", debit: 0, credit: 150 }),
    ]));
    await db.exec("set role authenticated");
    expect(await bankPosting(false, receiptPreview.entries)).toMatchObject({ replayed: false });
    expect(await bankPosting(false, receiptPreview.entries)).toMatchObject({ replayed: true });
    await db.exec("reset role");
    const afterBank = calculateStatements((await getStatements()).current);
    expect(afterBank.net).toBe(beforeBank.net);
    expect(afterBank.assets).toBe(afterBank.liabilities);
    expect((await getPcge()).accounts.find(row => row.code === "4497")?.balance).toBe(-150);

    const manualBankCollection = id(45);
    await db.query("select record_customer_collection($1,$2,150,$3,'Virement','REF-150',null)", [manualBankCollection, bankInvoices[2], today]);
    const potentialMatches = (await db.query<{ candidates: { id: string }[] }>(
      "select link_bank_receipt_payment($1) as candidates", [receipt],
    )).rows[0].candidates;
    expect(potentialMatches).toEqual([expect.objectContaining({ invoice_number: "BANK-3", amount: 150 })]);
    const linkedPayment = potentialMatches[0].id;
    const link = () => db.query("select link_bank_receipt_payment($1,$2) as result", [receipt, linkedPayment]);
    expect((await link()).rows).toEqual([{ result: { id: linkedPayment, amount: 150, replayed: false } }]);
    expect((await link()).rows).toEqual([{ result: { id: linkedPayment, replayed: true } }]);
    await expect(db.query("update invoice_payments set transaction_id=null where id=$1", [linkedPayment]))
      .rejects.toThrow("bank_receipt_allocation_immutable");
    await expect(db.query(`insert into accounting_reversals(id,company_id,original_type,original_id,correction_date,reason,actor_id)
      values ($1,$2,'bank',$3,$4,'Correction',$5)`, [id(46), company, receipt, today, owner]))
      .rejects.toThrow("bank_receipt_reversal_requires_reconciliation");
    expect((await db.query("select sum(montant)::text as amount, count(*)::int as count from invoice_payments where invoice_id=$1",
      [bankInvoices[2]])).rows).toEqual([{ amount: "150.00", count: 1 }]);
    expect((await db.query(`select compte, sum(debit)::text as debit, sum(credit)::text as credit
      from ecritures_comptables where source_id in ($1,$2) group by compte order by compte`, [receipt, linkedPayment])).rows).toEqual([
      { compte: "34211", debit: "0.00", credit: "600.00" },
      { compte: "34212", debit: "0.00", credit: "250.00" },
      { compte: "34213", debit: "0.00", credit: "150.00" },
      { compte: "4497", debit: "150.00", credit: "150.00" },
      { compte: "51412", debit: "1000.00", credit: "0.00" },
    ]);
    expect((await getPcge()).accounts.find(row => row.code === "4497")?.balance).toBe(0);
    const afterLink = calculateStatements((await getStatements()).current);
    expect(afterLink.net).toBe(beforeBank.net);
    expect(afterLink.assets).toBe(afterLink.liabilities);

    const mixedReceipt = id(47);
    const mixedInvoice = id(48);
    await db.query(`insert into invoices(id,user_id,client_id,currency,issue_date,invoice_type,status,total,invoice_number,updated_at)
      values($1,$2,$3,'MAD',$4,'facture','draft',100,'BANK-MIXED','2026-01-01T00:00:00Z')`, [mixedInvoice, owner, client, issueDate]);
    await bookSalesInvoice(postingDb, {
      id: mixedInvoice, invoice_number: "BANK-MIXED", issue_date: issueDate, total: 100,
      subtotal: 100, tax_amount: 0, items: [{ description: "Prestation", amount: 100, tva_rate: 0 }],
    }, company, null, null, { finalizeDraftInvoice: true, invoiceRevision: "2026-01-01T00:00:00Z" });
    await db.query(`insert into transactions(id,user_id,type,amount,date,workflow_status,currency,counterpart_account)
      values ($1,$2,'income',110,$3,'reviewed','MAD','7124')`, [mixedReceipt, owner, today]);
    await db.query("select confirm_payment_allocations($1,$2::jsonb,'manual',$3)", [mixedReceipt, JSON.stringify([
      { document_type: "client_invoice", document_id: mixedInvoice, amount: 100 },
    ]), id(49)]);
    const mixedPreview = (await db.query<{ result: { entries: { compte: string }[] } }>(
      "select post_bank_receipt($1,$2,null,'4497',true) as result", [mixedReceipt, company],
    )).rows[0].result.entries;
    const classifiedPreview = mixedPreview.map(line => line.compte === "4497" ? { ...line, compte: "7124" } : line);
    const postMixed = () => db.query("select post_bank_receipt($1,$2,null,'7124',false,$3)", [mixedReceipt, company, JSON.stringify(classifiedPreview)]);
    await expect(postMixed()).rejects.toThrow("bank_receipt_preview_changed");
    await db.query("update transactions set review_reason='Justificatif C-10 : prestation distincte' where id=$1", [mixedReceipt]);
    await postMixed();
    expect((await db.query("select credit::text from ecritures_comptables where source_id=$1 and compte='7124'", [mixedReceipt])).rows)
      .toEqual([{ credit: "10.00" }]);

    await db.query("update companies set pilot_go_live_date = $1::date + 1 where id=$2", [today, company]);
    expect((await getPcge()).accounts).toEqual([]);
    const outsideCoverage = await getStatements();
    expect(outsideCoverage.current.partialHistory).toBe(true);
    expect(outsideCoverage.current.accounts).toEqual([]);
    expect(outsideCoverage.evidence).toEqual([]);
  } finally {
    await db.close();
  }
}, 15_000);
