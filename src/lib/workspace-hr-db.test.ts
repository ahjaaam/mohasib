import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";

async function initializeHrDatabase(db: PGlite) {
  await db.exec(`
    create role service_role bypassrls;
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key);
    create table companies(id uuid primary key, user_id uuid, is_suspended boolean, subscription_status text);
    create table audit_logs(user_id uuid, company_id uuid, action text, entity_type text, entity_id uuid, changed_fields text[]);
    grant select on companies to service_role;
    grant insert on audit_logs to service_role;
    create table app_schema_version(singleton boolean primary key, version integer, applied_at timestamptz);
  `);
  const migration = await readFile("supabase/migrations/170_workspace_hr.sql", "utf8");
  await db.exec(migration);
  await db.exec(migration);
}

it("records scoped HR data once, excludes cancelled absences, and audits reads and writes", async () => {
  const db = new PGlite();
  try {
    await initializeHrDatabase(db);

    const company = randomUUID();
    const owner = randomUUID();
    const otherCompany = randomUUID();
    const otherOwner = randomUUID();
    const employee = randomUUID();
    const absence = randomUUID();
    await db.query("insert into companies values ($1, $2, false, 'active'), ($3, $4, false, 'active')",
      [company, owner, otherCompany, otherOwner]);
    await db.exec("set role authenticated");
    await expect(db.query("select * from workspace_hr_employees")).rejects.toThrow("permission denied");
    await expect(db.query("select read_workspace_hr($1,$2,'2026-11-01','2026-11-30')", [company, owner])).rejects.toThrow("permission denied");

    await db.exec("set role service_role");
    const read = (scope: string, actor: string, from = "2026-11-01", to = "2026-11-30") =>
      db.query<{ snapshot: { employees: { id: string; revision: number }[]; absences: { id: string }[] } }>(
        "select read_workspace_hr($1,$2,$3,$4) as snapshot", [scope, actor, from, to]);
    await expect(read(otherCompany, owner)).rejects.toThrow("hr_forbidden");
    const save = (revision: number | null, end: string | null = null) => db.query(
      "select save_workspace_hr_employee($1,$2,$3,$4,'Nora','Test','Comptabilité','Finance','2026-11-01',$5)",
      [company, owner, employee, revision, end]);
    await save(null);
    await save(null);
    const record = (scope: string, actor: string, id: string, from = "2026-11-29", to = "2026-12-02") => db.query(
      "select record_workspace_hr_absence($1,$2,$3,$4,'leave',$5,$6)", [scope, actor, id, employee, from, to]);
    await expect(record(otherCompany, otherOwner, randomUUID())).rejects.toThrow("hr_employee_missing");
    await expect(record(company, owner, randomUUID(), "2026-10-29")).rejects.toThrow("hr_absence_outside_employment");
    await record(company, owner, absence);
    await record(company, owner, absence);
    await expect(record(company, owner, randomUUID())).rejects.toThrow("hr_absence_overlap");
    await expect(save(1, "2026-11-30")).rejects.toThrow("hr_employee_absences_outside_employment");
    await save(1);
    await expect(save(1)).rejects.toThrow("hr_employee_conflict");

    expect((await read(company, owner)).rows[0].snapshot).toMatchObject({
      employees: [{ id: employee, revision: 2 }], absences: [{ id: absence }],
    });
    expect((await read(company, owner, "2026-12-01", "2026-12-01")).rows[0].snapshot.absences).toMatchObject([{ id: absence }]);
    const cancel = (scope: string, actor: string) =>
      db.query("select cancel_workspace_hr_absence($1,$2,$3)", [scope, actor, absence]);
    await expect(cancel(otherCompany, otherOwner)).rejects.toThrow("hr_absence_missing");
    await cancel(company, owner);
    await cancel(company, owner);
    expect((await read(company, owner)).rows[0].snapshot.absences).toEqual([]);
    expect((await read(otherCompany, otherOwner)).rows[0].snapshot).toEqual({ employees: [], absences: [] });

    await db.exec("reset role");
    const audit = await db.query("select action, entity_type, count(*)::int as count from audit_logs group by 1,2");
    expect(audit.rows).toEqual(expect.arrayContaining([
      { action: "READ", entity_type: "workspace_hr", count: 4 },
      { action: "CREATE", entity_type: "workspace_hr_employee", count: 1 },
      { action: "UPDATE", entity_type: "workspace_hr_employee", count: 1 },
      { action: "CREATE", entity_type: "workspace_hr_absence", count: 1 },
      { action: "CANCEL", entity_type: "workspace_hr_absence", count: 1 },
    ]));
    await db.query("update companies set subscription_status = 'expired' where id = $1", [company]);
    await db.exec("set role service_role");
    await expect(read(company, owner)).resolves.toBeDefined();
    await expect(save(2)).rejects.toThrow("hr_forbidden");
  } finally {
    await db.close();
  }
});

it("stores monthly inputs as exact units and scopes, revises and audits the export", async () => {
  const db = new PGlite();
  try {
    await initializeHrDatabase(db);
    const migration = await readFile("supabase/migrations/171_workspace_payroll_preparation.sql", "utf8");
    await db.exec(migration);
    await db.exec(migration);
    const company = randomUUID();
    const owner = randomUUID();
    const otherCompany = randomUUID();
    const otherOwner = randomUUID();
    const employee = randomUUID();
    await db.query("insert into companies values ($1,$2,false,'active'),($3,$4,false,'active')",
      [company, owner, otherCompany, otherOwner]);
    await db.query("insert into workspace_hr_employees values ($1,$2,'Salma','Test','Ventes','Commerce','2026-10-01',null,1)",
      [employee, company]);
    await db.exec("set role authenticated");
    await expect(db.query("select * from workspace_payroll_inputs")).rejects.toThrow("permission denied");
    await expect(db.query("select read_workspace_payroll_preparation($1,$2,'2026-11-01', true)", [company, owner]))
      .rejects.toThrow("permission denied");

    await db.exec("set role service_role");
    const values = {
      base_centimes: 380052, bonus_centimes: 17525, commission_centimes: 0, advance_centimes: 8000,
      regular_hours: 17250, day_overtime: 150, night_overtime: 0, rest_overtime: 0, holiday_overtime: 0,
    };
    const save = (scope: string, actor: string, revision: number | null, month = "2026-11-01", inputs = values) =>
      db.query("select save_workspace_payroll_inputs($1,$2,$3,$4,$5,$6)",
        [scope, actor, employee, month, revision, JSON.stringify(inputs)]);
    await expect(save(company, otherOwner, null)).rejects.toThrow("hr_forbidden");
    await expect(save(otherCompany, otherOwner, null)).rejects.toThrow("hr_employee_outside_period");
    await expect(save(company, owner, null, "2026-09-01")).rejects.toThrow("hr_employee_outside_period");
    await expect(save(company, owner, null, "2026-11-01", { ...values, regular_hours: 74000 })).rejects.toThrow("check constraint");

    await save(company, owner, null);
    await save(company, owner, null);
    await save(company, owner, 1, "2026-11-01", { ...values, bonus_centimes: 18025 });
    await expect(save(company, owner, 1)).rejects.toThrow("payroll_inputs_conflict");

    const read = (scope: string, actor: string, month: string, exporting = false) =>
      db.query<{ snapshot: { inputs: Record<string, unknown>[] } }>(
        "select read_workspace_payroll_preparation($1,$2,$3,$4) as snapshot", [scope, actor, month, exporting]);
    expect((await read(company, owner, "2026-11-01", true)).rows[0].snapshot.inputs).toMatchObject([
      { ...values, employee_id: employee, bonus_centimes: 18025, revision: 2 },
    ]);
    expect((await read(company, owner, "2026-12-01")).rows[0].snapshot.inputs).toEqual([]);
    expect((await read(otherCompany, otherOwner, "2026-11-01")).rows[0].snapshot.inputs).toEqual([]);

    await db.exec("reset role");
    const { rows } = await db.query("select action, entity_type from audit_logs where entity_type like 'workspace_payroll%'");
    expect(rows).toEqual([
      { action: "CREATE", entity_type: "workspace_payroll_inputs" },
      { action: "UPDATE", entity_type: "workspace_payroll_inputs" },
      { action: "EXPORT", entity_type: "workspace_payroll_preparation" },
      { action: "READ", entity_type: "workspace_payroll_preparation" },
      { action: "READ", entity_type: "workspace_payroll_preparation" },
    ]);
  } finally {
    await db.close();
  }
});

it("keeps dated contract revisions, limits CNSS visibility, and attaches the right month’s versions", async () => {
  const db = new PGlite();
  try {
    await initializeHrDatabase(db);
    await db.exec(await readFile("supabase/migrations/171_workspace_payroll_preparation.sql", "utf8"));
    const migration = await readFile("supabase/migrations/172_workspace_employment_history.sql", "utf8");
    await db.exec(migration);
    await db.exec(migration);
    const company = randomUUID(), owner = randomUUID(), employee = randomUUID();
    const otherCompany = randomUUID(), otherOwner = randomUUID();
    const first = randomUUID(), correction = randomUUID(), change = randomUUID();
    await db.query("insert into auth.users values ($1),($2)", [owner, otherOwner]);
    await db.query("insert into companies values ($1,$2,false,'active'),($3,$4,false,'active')",
      [company, owner, otherCompany, otherOwner]);
    await db.query("insert into workspace_hr_employees values ($1,$2,'Salma','Test','Ancien poste','','2026-09-01',null,1)",
      [employee, company]);
    await db.exec("set role authenticated");
    await expect(db.query("select * from workspace_employment_versions")).rejects.toThrow("permission denied");
    await expect(db.query("select * from workspace_hr_social_identity")).rejects.toThrow("permission denied");

    await db.exec("set role service_role");
    const record = (id: string, prior: string | null, effective_on: string, gross_monthly_centimes: number, position = "Conseillère") =>
      db.query("select save_workspace_employment_version($1,$2,$3,$4,$5,$6)", [company, owner, employee, id, prior, JSON.stringify({
        effective_on, contract_kind: "cdi", part_time: false, position, department: "Ventes",
        cost_center: "AG-CASA", gross_monthly_centimes, reason: "Contrat et avenants de test",
      })]);
    await expect(record(randomUUID(), null, "2026-08-31", 500000)).rejects.toThrow("hr_employment_date_invalid");
    await record(first, null, "2026-09-01", 500000);
    await record(first, null, "2026-09-01", 500000);
    await record(correction, first, "2026-09-01", 510000);
    await expect(record(randomUUID(), first, "2026-09-01", 520000)).rejects.toThrow("hr_employment_version_conflict");
    await record(change, null, "2026-11-14", 600000, "Responsable");
    await db.query("select save_workspace_cnss_number($1,$2,$3,$4)", [company, owner, employee, "00001234"]);
    await expect(db.query("select save_workspace_hr_employee($1,$2,$3,1,'Salma','Test','Ancien poste','','2026-09-15',null)",
      [company, owner, employee])).rejects.toThrow("hr_employee_versions_outside_employment");

    const file = (scope: string, actor: string) => db.query<{ result: unknown }>(
      "select read_workspace_employee_file($1,$2,$3) as result", [scope, actor, employee]);
    expect((await file(company, owner)).rows[0].result).toMatchObject({
      cnssNumber: "00001234",
      versions: [{ id: change }, { id: correction, revision: 2 }, { id: first, revision: 1 }],
    });
    expect((await file(otherCompany, otherOwner)).rows[0].result).toBeNull();
    await expect(file(company, otherOwner)).rejects.toThrow("hr_forbidden");

    const asOf = (day: string) => db.query<{ result: { employees: Record<string, unknown>[] } }>(
      "select read_workspace_hr_as_of($1,$2,$3) as result", [company, owner, day]);
    expect((await asOf("2026-10-31")).rows[0].result.employees[0]).toMatchObject({
      position: "Ancien poste", current_assignment: { position: "Conseillère" },
    });
    const current = (await asOf("2026-11-14")).rows[0].result.employees[0];
    expect(current).toMatchObject({ current_assignment: { position: "Responsable" } });
    expect(JSON.stringify(current)).not.toContain("600000");

    const payroll = (month: string, exportFile: boolean) => db.query<{ result: unknown }>(
      "select read_workspace_linked_payroll_preparation($1,$2,$3,$4) as result", [company, owner, month, exportFile]);
    expect((await payroll("2026-10-01", false)).rows[0].result).toMatchObject({
      employment: [{ cnss_number: null, has_cnss: true, versions: [{ id: correction, gross_monthly_centimes: 510000 }] }],
    });
    expect((await payroll("2026-11-01", true)).rows[0].result).toMatchObject({
      employment: [{ cnss_number: "00001234", versions: [{ id: correction }, { id: change }] }],
    });
  } finally {
    await db.close();
  }
});

it("retains original payslips and corrections with tenant-scoped and audited access", async () => {
  const db = new PGlite();
  try {
    await initializeHrDatabase(db);
    await db.exec("create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);");
    for (const file of ["171_workspace_payroll_preparation", "172_workspace_employment_history", "173_workspace_payslip_register"]) {
      await db.exec(await readFile(`supabase/migrations/${file}.sql`, "utf8"));
    }
    await db.exec(await readFile("supabase/migrations/173_workspace_payslip_register.sql", "utf8"));
    expect((await db.query("select public from storage.buckets where id = 'workspace-payslips'")).rows).toEqual([{ public: false }]);

    const company = randomUUID(), owner = randomUUID(), employee = randomUUID();
    const otherCompany = randomUUID(), otherOwner = randomUUID();
    const original = randomUUID(), correction = randomUUID();
    await db.query("insert into auth.users values ($1),($2)", [owner, otherOwner]);
    await db.query("insert into companies values ($1,$2,false,'active'),($3,$4,false,'active')",
      [company, owner, otherCompany, otherOwner]);
    await db.query("insert into workspace_hr_employees values ($1,$2,'Salma','Test','Ventes','','2026-11-01','2027-01-31',1)",
      [employee, company]);
    await db.exec("set role authenticated");
    await expect(db.query("select * from workspace_payslips")).rejects.toThrow("permission denied");
    await expect(db.query("select read_workspace_payslip_file($1,$2,$3)", [company, owner, original])).rejects.toThrow("permission denied");
    await db.exec("set role service_role");

    const archive = (id: string, prior: string | null, hash: string, reason: string | null, month = "2026-11-01") =>
      db.query<{ result: string }>("select archive_workspace_payslip($1,$2,$3,$4,$5,$6,$7,$8) as result",
        [company, owner, employee, month, id, prior, hash, reason]);
    const read = (scope: string, actor: string, id: string) =>
      db.query<{ result: unknown }>("select read_workspace_payslip_file($1,$2,$3) as result", [scope, actor, id]);
    const a = "a".repeat(64), b = "b".repeat(64);
    await expect(archive(original, null, a, null, "2026-10-01")).rejects.toThrow("hr_employee_outside_period");
    expect((await archive(original, null, a, null)).rows[0].result).toBe(original);
    expect((await archive(randomUUID(), null, a, null)).rows[0].result).toBe(original);
    await expect(archive(correction, null, b, null)).rejects.toThrow("payslip_version_conflict");
    await expect(archive(correction, original, b, null)).rejects.toThrow("payslip_reason_required");
    expect((await archive(correction, original, b, "Correction du comptable")).rows[0].result).toBe(correction);

    const register = await db.query<{ result: { payslips: unknown[] } }>(
      "select read_workspace_payslip_register($1,$2,'2026-11-01') as result", [company, owner]);
    expect(register.rows[0].result.payslips).toMatchObject([
      { id: correction, version: 2, correction_reason: "Correction du comptable" }, { id: original, version: 1 },
    ]);
    expect((await read(company, owner, original)).rows[0].result).toMatchObject({ version: 1, sha256: a });
    expect((await read(otherCompany, otherOwner, original)).rows[0].result).toBeNull();
    await expect(db.query("update workspace_payslips set sha256 = $1", [b])).rejects.toThrow("permission denied");

    await db.exec("reset role");
    const { rows } = await db.query("select action, entity_type from audit_logs where entity_type like 'workspace_payslip%' order by action");
    expect(rows).toEqual([
      { action: "CREATE", entity_type: "workspace_payslip" },
      { action: "DOWNLOAD", entity_type: "workspace_payslip" },
      { action: "READ", entity_type: "workspace_payslip_register" },
      { action: "UPDATE", entity_type: "workspace_payslip" },
    ]);
  } finally {
    await db.close();
  }
});
