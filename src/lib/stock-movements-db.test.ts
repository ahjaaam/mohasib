import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("records stock once, preserves balances on failure, and scopes linked documents", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role service_role;
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create table app_schema_version(singleton boolean primary key, version integer, applied_at timestamptz);
      create table invoice_items_catalog(
        id uuid primary key, user_id uuid references auth.users on delete cascade, dossier_id uuid
      );
      create table receipts(id uuid primary key, user_id uuid, dossier_id uuid, document_area text, ocr_data jsonb, status text);
      create table invoices(id uuid primary key, user_id uuid, dossier_id uuid, invoice_type text, status text);
    `);
    await db.exec(await readFile("supabase/migrations/144_stock_movements.sql", "utf8"));
    await db.exec(await readFile("supabase/migrations/145_stock_losses_and_counts.sql", "utf8"));

    const owner = randomUUID();
    const otherOwner = randomUUID();
    const article = randomUUID();
    const invoice = randomUUID();
    const purchase = randomUUID();
    await db.query("insert into auth.users values ($1), ($2)", [owner, otherOwner]);
    await db.query("insert into invoice_items_catalog values ($1, $2, null)", [article, owner]);
    await db.query("insert into stock_items(catalog_item_id,owner_id) values ($1,$2)", [article, owner]);
    await db.query("insert into invoices values ($1,$2,null,'facture','sent')", [invoice, owner]);
    await db.query(`insert into receipts values ($1,$2,null,'purchase','{"document_type":"invoice"}','matched')`, [purchase, owner]);

    function record(kind: string, quantity: number, options: {
      id?: string; actor?: string; expected?: number; document?: string; note?: string;
    } = {}) {
      const { id = randomUUID(), actor = owner, expected = 0, document = null, note = null } = options;
      return db.query("select record_stock_movement($1,$2,$2,$3,$4,$5,$6,$7,$8)",
        [id, actor, article, kind, quantity, expected, note, document]);
    }

    await expect(record("receipt", 1, { actor: otherOwner })).rejects.toThrow("stock_item_missing");
    await expect(record("receipt", 1, { document: invoice })).rejects.toThrow("stock_document_invalid");
    await record("opening", 3);
    await expect(record("opening", 3)).rejects.toThrow("stock_opening_already_recorded");

    const dispatch = { id: randomUUID(), document: invoice };
    await record("receipt", 2.125, { document: purchase });
    await record("dispatch", 4, dispatch);
    await record("dispatch", 4, dispatch);
    await expect(record("dispatch", 3, dispatch)).rejects.toThrow("stock_request_conflict");
    await expect(record("dispatch", 2)).rejects.toThrow("stock_insufficient");
    await expect(record("count", 0, { expected: 3 })).rejects.toThrow("stock_count_stale");
    await record("return", 0.25, { document: invoice });
    await record("count", 1, { expected: 1.375 });

    expect((await db.query("select quantity::text from stock_items")).rows).toEqual([{ quantity: "1.000" }]);
    expect((await db.query("select count(*)::int as movements from stock_movements")).rows).toEqual([{ movements: 5 }]);
    await expect(record("loss", 0.5)).rejects.toThrow("stock_loss_reason_required");
    await expect(record("loss", 2, { note: "Produit endommagé" })).rejects.toThrow("stock_insufficient");
    await record("loss", 0.5, { note: "Produit endommagé" });
    expect((await db.query("select delta::text, note from stock_movements where kind = 'loss'")).rows)
      .toEqual([{ delta: "-0.500", note: "Produit endommagé" }]);

    const secondArticle = randomUUID();
    await db.query("insert into invoice_items_catalog values ($1,$2,null)", [secondArticle, owner]);
    await db.query("insert into stock_items(catalog_item_id,owner_id) values ($1,$2)", [secondArticle, owner]);
    const session = randomUUID();
    const lines = [
      { itemId: article, expectedQuantity: 0.5, quantity: 0.25 },
      { itemId: secondArticle, expectedQuantity: 0, quantity: 2 },
    ].sort((a, b) => a.itemId.localeCompare(b.itemId));
    function count(input: typeof lines) {
      return db.query("select record_stock_count($1,$2,$2,$3)", [session, owner, JSON.stringify(input)]);
    }
    await expect(count([lines[0], { ...lines[1], expectedQuantity: 10 }])).rejects.toThrow("stock_count_stale");
    expect((await db.query("select * from stock_count_sessions")).rows).toEqual([]);
    expect((await db.query("select * from stock_movements where count_session_id is not null")).rows).toEqual([]);
    await count(lines);
    await count([...lines].reverse());
    expect((await db.query("select quantity_after::text from stock_movements where count_session_id = $1 order by quantity_after",
      [session])).rows).toEqual([{ quantity_after: "0.250" }, { quantity_after: "2.000" }]);
    await expect(db.query("delete from invoice_items_catalog where id = $1", [article])).rejects.toThrow("foreign key");
    expect((await db.query("select has_table_privilege('authenticated', 'stock_movements', 'insert') as allowed")).rows)
      .toEqual([{ allowed: false }]);
    await db.query("delete from auth.users where id = $1", [owner]);
    expect((await db.query("select * from stock_movements")).rows).toEqual([]);
  } finally {
    await db.close();
  }
}, 15_000);
