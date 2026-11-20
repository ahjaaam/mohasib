import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("publishes the quote link only when posting succeeds and replays the original conversion", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql as 'select null::uuid';
      create table app_schema_version(singleton bool primary key, version int, applied_at timestamptz);
      create table accounting_periods(mois int, annee int, is_locked bool, is_unlocked bool, company_id uuid, dossier_id uuid);
      create table invoices (
        id uuid primary key, user_id uuid, dossier_id uuid, client_id uuid, invoice_number text unique,
        invoice_type text, status text, issue_date date, due_date date, subtotal numeric,
        tax_rate numeric, tax_amount numeric, total numeric, currency text, notes text, items jsonb,
        devis_notes text, devis_status text, converted_to_invoice_id uuid, updated_at timestamptz,
        vat_treatment text, payment_method text, discount_type text, discount_mode text,
        discount_value numeric, discount_amount numeric
      );
      create table fixture_posted(invoice_id uuid primary key);
      create function member_has_permission(text,text,uuid,uuid) returns bool language sql as 'select true';
      create function finalize_invoice_accounting_entries(uuid,uuid,text,uuid,jsonb)
        returns boolean language plpgsql as $$
        begin
          if jsonb_array_length($5) = 0 then raise exception 'fixture_booking_failed'; end if;
          insert into fixture_posted values ($4);
          update invoices set status='sent' where id=$4;
          return true;
        end $$;
    `);
    await db.exec(await readFile("supabase/migrations/154_atomic_quote_conversion.sql", "utf8"));
    const quote = "00000000-0000-4000-8000-000000000001";
    const first = "00000000-0000-4000-8000-000000000002";
    const retry = "00000000-0000-4000-8000-000000000003";
    const revision = "2026-01-01T00:00:00Z";
    await db.query(`insert into invoices(id, user_id, invoice_number, invoice_type, status, devis_status, updated_at,
      currency, subtotal, tax_amount, total, discount_type, discount_amount)
      values($1,$1,'D-1','devis','sent','envoyé',$2,'MAD',100,18,108,'remise_commerciale',10)`, [quote, revision]);
    const convert = (id: string, entries: object[]) => db.query<{ result: Record<string, unknown> }>(`
      select convert_accepted_quote($1,$2,$3,'F-1',(now() at time zone 'Africa/Casablanca')::date,
        (now() at time zone 'Africa/Casablanca')::date + 30,null,null,$4::jsonb) as result
    `, [quote, revision, id, JSON.stringify(entries)]);
    await expect(convert(first, [{}])).rejects.toThrow("quote_not_accepted");
    await db.query("update invoices set devis_status='accepté' where id=$1", [quote]);
    await expect(convert(first, [])).rejects.toThrow("fixture_booking_failed");
    expect((await db.query("select id, converted_to_invoice_id from invoices")).rows)
      .toEqual([{ id: quote, converted_to_invoice_id: null }]);
    expect((await convert(first, [{}])).rows[0].result)
      .toEqual({ invoice_id: first, invoice_number: "F-1", replayed: false });
    expect((await convert(retry, [])).rows[0].result)
      .toEqual({ invoice_id: first, invoice_number: "F-1", replayed: true });
    expect((await db.query("select * from fixture_posted")).rows).toEqual([{ invoice_id: first }]);
    expect((await db.query("select status,total::int,discount_amount::int from invoices where id=$1", [first])).rows)
      .toEqual([{ status: "sent", total: 108, discount_amount: 10 }]);
  } finally {
    await db.close();
  }
}, 15_000);
