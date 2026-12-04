import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const owner = id(1), company = id(2), customer = id(3), project = id(4), entry = id(5);
const db = new PGlite();

beforeAll(async () => {
  await db.exec(`
    create schema auth;
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table auth.users(id uuid primary key);
    create table public.companies (
      id uuid primary key, user_id uuid not null, is_suspended boolean not null default false,
      subscription_status text not null default 'active', plan text not null default 'starter',
      invoice_payment_delay text, invoice_payment_method text
    );
    create table public.app_schema_version(singleton boolean primary key, version integer, applied_at timestamptz);
    create table public.clients (id uuid primary key, user_id uuid not null, dossier_id uuid, invoice_payment_delay text);
    create type invoice_status as enum ('draft','sent','paid','overdue','partiellement_payee','cancelled');
    create table public.invoices (
      id uuid primary key default gen_random_uuid(), user_id uuid not null, dossier_id uuid,
      client_id uuid references clients(id), invoice_number text not null, invoice_type text,
      status invoice_status not null, issue_date date, due_date date, currency text, items jsonb,
      payment_method text, vat_treatment text, subtotal numeric(12,2), total numeric(12,2),
      tax_rate numeric(5,2), tax_amount numeric(12,2), discount_type text, discount_mode text,
      discount_value numeric, discount_amount numeric, unique(user_id, invoice_number)
    );
    grant select, insert, update, delete on companies, clients, invoices to service_role;
    insert into auth.users values ('${owner}');
    insert into companies (id, user_id, invoice_payment_delay) values ('${company}', '${owner}', '30 jours');
    insert into clients values ('${customer}', '${owner}', null, '15 jours');
  `);
  for (const migration of ["167_workspace_projects.sql", "168_project_billing_workflow.sql"]) {
    await db.exec(await readFile(`supabase/migrations/${migration}`, "utf8"));
  }
  await db.exec(`
    insert into workspace_projects (id, company_id, name, status)
      values ('${project}', '${company}', 'Atlas', 'in_progress');
    insert into workspace_project_links (project_id, kind, target_id)
      values ('${project}', 'client', '${customer}');
    insert into workspace_project_entries (id, project_id, kind, title, entry_date, hours, cost, billable_value)
      values ('${entry}', '${project}', 'time', 'Atelier', '2026-11-20', 2, 50, 100);
  `);
});

afterAll(() => db.close());

async function draft(request: string, amount: number, entryId = entry, tax = 20, treatment: string | null = null) {
  const result = await db.query<{ draft: string }>(
    "select create_project_invoice_draft($1,$2,$3,$4,$5,'2026-11-20',$6,$7,$8) as draft",
    [company, project, customer, request, `F-${request.slice(-3)}`, tax, treatment, JSON.stringify([{ entry_id: entryId, amount }])],
  );
  return result.rows[0].draft;
}

describe("project invoice allocations", () => {
  it("atomically reserves amounts, supports retry, and allows billing the rest after a draft is deleted", async () => {
    await db.exec("set role service_role");
    try {
      await expect(draft(id(6), 55)).rejects.toThrow("project_billing_invalid_lines");
      await db.query("update workspace_project_entries set approved_for_billing=true where id=$1", [entry]);
      await expect(draft(id(6), 55)).resolves.toEqual(id(6));
      await expect(draft(id(6), 55)).resolves.toEqual(id(6));
      await expect(draft(id(7), 45.01)).rejects.toThrow("project_billing_amount_changed");
      const invoice = await db.query("select status,subtotal,tax_amount,total,due_date::text,items,project_billing_project_id from invoices where id=$1", [id(6)]);
      expect(invoice.rows[0]).toMatchObject({
        status: "draft", subtotal: "55.00", total: "66.00", due_date: "2026-12-05", project_billing_project_id: project,
        items: [{ description: "Atelier", project_entry_id: entry, amount: 55 }],
      });

      await expect(db.query("update invoices set items='[]' where id=$1", [id(6)])).rejects.toThrow("project_invoice_lines_immutable");
      await expect(db.query("delete from workspace_project_links where target_id=$1", [id(6)])).rejects.toThrow("project_invoice_link_immutable");
      await expect(db.query("update workspace_project_entries set billable_value=54 where id=$1", [entry])).rejects.toThrow("project_entry_already_billed");

      await db.query("update invoices set status='sent' where id=$1", [id(6)]);
      await expect(draft(id(7), 45)).resolves.toEqual(id(7));
      await db.query("delete from invoices where id=$1", [id(7)]);
      expect((await db.query("select * from workspace_project_links where target_id=$1", [id(7)])).rows).toHaveLength(0);
      await expect(draft(id(8), 45)).resolves.toEqual(id(8));
    } finally {
      await db.exec("reset role");
    }
  });

  it("bills approved achieved milestones in fixed-fee mode and guards legacy invoice links", async () => {
    const milestone = id(9), legacy = id(10);
    await db.query("update workspace_projects set billing_mode='fixed_fee' where id=$1", [project]);
    await db.query("insert into workspace_project_entries (id,project_id,kind,title,cost,billable_value,approved_for_billing) values ($1,$2,'milestone','Livraison',0,700,true)", [milestone, project]);
    await expect(draft(id(11), 700, milestone)).rejects.toThrow("project_billing_invalid_lines");
    await db.query("update workspace_project_entries set completed=true where id=$1", [milestone]);
    expect((await db.query("select approved_for_billing from workspace_project_entries where id=$1", [milestone])).rows[0]).toEqual({ approved_for_billing: false });
    await db.query("update workspace_project_entries set approved_for_billing=true where id=$1", [milestone]);
    await db.query("insert into invoices (id,user_id,invoice_number,status) values ($1,$2,'F-LEGACY','sent')", [legacy, owner]);
    await db.query("insert into workspace_project_links (project_id,kind,target_id) values ($1,'invoice',$2)", [project, legacy]);
    await expect(draft(id(11), 700, milestone)).rejects.toThrow("project_billing_manual_invoices");
    await db.query("delete from workspace_project_links where target_id=$1", [legacy]);
    await expect(draft(id(11), 700, milestone, 0)).rejects.toThrow("project_billing_invalid_lines");
    await expect(draft(id(11), 700, milestone, 0, "exempt_with_deduction")).resolves.toEqual(id(11));
  });

  it("keeps the service-only billing function and allocations inaccessible to authenticated clients", async () => {
    const { rows } = await db.query(`
      select has_function_privilege('authenticated',
        'create_project_invoice_draft(uuid,uuid,uuid,uuid,text,date,numeric,text,jsonb)', 'execute') as execute,
        has_table_privilege('authenticated','workspace_project_invoice_lines','SELECT') as read
    `);
    expect(rows).toEqual([{ execute: false, read: false }]);
  });
});
