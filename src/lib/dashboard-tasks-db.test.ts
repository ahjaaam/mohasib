import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("persists tasks and prevents users from reading or changing another user's tasks", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create schema auth; grant usage on schema auth to authenticated;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql as $$ select current_setting('request.jwt.claim.sub', true)::uuid $$;
      create table app_schema_version(singleton boolean primary key, version integer, applied_at timestamptz);`);
    await db.exec(await readFile("supabase/migrations/150_dashboard_tasks.sql", "utf8"));
    const first = randomUUID(); const second = randomUUID(); const id = randomUUID();
    await db.query("insert into auth.users values ($1), ($2)", [first, second]);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [first]);
    await db.exec("set role authenticated");
    await db.query("insert into dashboard_tasks(id, user_id, title) values ($1,$2,'Appeler le client')", [id, first]);
    expect((await db.query("select title from dashboard_tasks")).rows).toEqual([{ title: "Appeler le client" }]);
    await db.exec("update dashboard_tasks set completed_at = now()");
    expect((await db.query<{ done: boolean }>("select completed_at is not null as done from dashboard_tasks")).rows[0].done).toBe(true);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [second]);
    expect((await db.query("select * from dashboard_tasks")).rows).toEqual([]);
    expect((await db.query("update dashboard_tasks set title = 'Changed' returning id")).rows).toEqual([]);
    await expect(db.query("insert into dashboard_tasks(id,user_id,title) values ($1,$2,'Forged')", [randomUUID(), first])).rejects.toThrow("row-level security");
    await db.exec("set role anon");
    await expect(db.query("select * from dashboard_tasks")).rejects.toThrow("permission denied");
  } finally { await db.close(); }
});
