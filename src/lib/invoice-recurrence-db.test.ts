import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("creates one draft and notification per period and keeps the cursor on failure", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role service_role;
      create role anon;
      create role authenticated;
      create table app_schema_version(singleton boolean primary key, version integer, applied_at timestamptz);
      create table companies(user_id uuid primary key, invoice_payment_delay text);
      create table dossiers(id uuid primary key, fiduciaire_user_id uuid, invoice_payment_delay text);
      create table clients(id uuid primary key, user_id uuid, dossier_id uuid, name text);
      create table invoices(
        id uuid primary key default gen_random_uuid(), user_id uuid, dossier_id uuid, client_id uuid,
        invoice_number text unique, invoice_type text, status text, issue_date date, due_date date,
        subtotal numeric, tax_rate numeric, tax_amount numeric, total numeric, currency text, items jsonb,
        notes text, payment_method text, vat_treatment text, discount_type text, discount_mode text,
        discount_value numeric, discount_amount numeric
      );
      create table notifications(user_id uuid, type text, title text, message text, link text);
    `);
    await db.exec(await readFile("supabase/migrations/142_invoice_billing_automation.sql", "utf8"));

    const owner = "00000000-0000-4000-8000-000000000001";
    const client = "00000000-0000-4000-8000-000000000002";
    const source = "00000000-0000-4000-8000-000000000003";
    await db.query("insert into companies values ($1, '30 jours')", [owner]);
    await db.query("insert into clients(id,user_id,name,invoice_payment_delay) values ($1,$2,'Agence','15 jours')", [client, owner]);
    await db.query(`insert into invoices (id,user_id,client_id,invoice_number,invoice_type,status,currency,total)
      values ($1,$2,$3,'F-2027-0001','facture','sent','MAD',1200)`, [source, owner, client]);

    const schedule = (day: number, today: string) => db.query<{ next: string }>(
      "select (set_recurring_invoice_schedule($1,$2,$3)).next_run_on::text as next", [source, day, today],
    );
    const create = (number: string) => db.query<{ draft: string | null }>(
      "select create_recurring_invoice_draft($1,'2027-02-28','2027-02-28',$2) as draft", [source, number],
    );

    expect((await schedule(31, "2027-02-01")).rows[0].next).toBe("2027-02-28");
    await expect(create("F-2027-0001")).rejects.toThrow();
    expect((await schedule(31, "2027-02-28")).rows[0].next).toBe("2027-02-28");
    expect((await create("F-2027-0002")).rows[0].draft).toBeTruthy();
    expect((await create("F-2027-0003")).rows[0].draft).toBeNull();
    expect((await schedule(30, "2027-02-28")).rows[0].next).toBe("2027-03-30");
    expect((await db.query("select issue_date::text, due_date::text, total::int from invoices where status = 'draft'")).rows)
      .toEqual([{ issue_date: "2027-02-28", due_date: "2027-03-15", total: 1200 }]);
    expect((await db.query("select type from notifications")).rows).toEqual([{ type: "recurring_invoice_draft" }]);
    expect((await db.query("select has_function_privilege('authenticated', 'create_recurring_invoice_draft(uuid,date,date,text)', 'execute') as allowed")).rows)
      .toEqual([{ allowed: false }]);
  } finally {
    await db.close();
  }
}, 15_000);
