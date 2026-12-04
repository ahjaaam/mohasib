import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

it("protects event storage and rejects incomplete or inverted time ranges", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role service_role bypassrls;
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create table public.users(id uuid primary key);
      create table companies(id uuid primary key);
      create table app_schema_version(singleton boolean primary key, version integer, applied_at timestamptz);
    `);
    await db.exec(await readFile("supabase/migrations/149_workspace_calendar_events.sql", "utf8"));
    const owner = randomUUID(); const company = randomUUID();
    await db.query("insert into users(id) values ($1)", [owner]);
    await db.query("insert into companies(id) values ($1)", [company]);
    const insert = `insert into workspace_calendar_events(id, company_id, owner_id, title, event_date, start_time, end_time)
      values ($1, $2, $3, 'Réunion', '2026-11-18', $4, $5)`;
    await expect(db.query(insert, [randomUUID(), company, owner, "10:00", null])).rejects.toThrow("check constraint");
    await expect(db.query(insert, [randomUUID(), company, owner, "10:00", "09:00"])).rejects.toThrow("check constraint");
    await db.exec("set role service_role");
    await db.query(insert, [randomUUID(), company, owner, "09:00", "10:00"]);
    await db.exec("update workspace_calendar_events set removed_at = now()");
    expect((await db.query("select id from workspace_calendar_events where removed_at is null")).rows).toEqual([]);
    await db.exec("set role authenticated");
    await expect(db.query("select * from workspace_calendar_events")).rejects.toThrow("permission denied");
  } finally { await db.close(); }
});
