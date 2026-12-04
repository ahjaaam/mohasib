import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("retires saved prompts without deleting existing records", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      grant usage on schema auth to authenticated;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql as $$
        select current_setting('request.jwt.claim.sub', true)::uuid
      $$;
      create table public.app_schema_version (
        singleton boolean primary key, version integer, applied_at timestamptz
      );
    `);
    await db.exec(await readFile("supabase/migrations/174_chat_saved_prompts.sql", "utf8"));

    const owner = randomUUID();
    const other = randomUUID();
    const id = randomUUID();
    await db.query("insert into auth.users values ($1), ($2)", [owner, other]);
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [owner]);

    const insert = `insert into chat_saved_prompts (id, user_id, title, prompt)
      values ($1, $2, $3, $4) on conflict (user_id, id) do nothing returning title, prompt`;
    expect((await db.query(insert, [id, owner, "Bilan du mois", "Résume mon activité."])).rows)
      .toEqual([{ title: "Bilan du mois", prompt: "Résume mon activité." }]);
    expect((await db.query(insert, [id, owner, "Autre titre", "Autre demande."])).rows).toEqual([]);
    expect((await db.query("select title from chat_saved_prompts")).rows).toEqual([{ title: "Bilan du mois" }]);

    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [other]);
    expect((await db.query("select title from chat_saved_prompts")).rows).toEqual([]);
    await expect(db.query(insert, [randomUUID(), owner, "Tentative", "Texte"])).rejects.toThrow("row-level security");
    expect((await db.query(insert, [id, other, "Mon prompt", "Ma demande."])).rows)
      .toEqual([{ title: "Mon prompt", prompt: "Ma demande." }]);

    await db.exec("set role anon");
    await expect(db.query("select * from chat_saved_prompts")).rejects.toThrow("permission denied");

    await db.exec("reset role");
    await db.exec(await readFile("supabase/migrations/176_retire_chat_saved_prompts.sql", "utf8"));
    expect((await db.query("select title from chat_saved_prompts order by title")).rows)
      .toEqual([{ title: "Bilan du mois" }, { title: "Mon prompt" }]);

    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [owner]);
    await expect(db.query("select * from chat_saved_prompts")).rejects.toThrow("permission denied");
    await expect(db.query(insert, [randomUUID(), owner, "Nouveau", "Texte"])).rejects.toThrow("permission denied");
  } finally {
    await db.close();
  }
});
