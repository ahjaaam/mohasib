import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createAdminClient: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => mocks);
vi.mock("@/lib/dossier-scope", async () => import("./dossier-scope"));
import { can, type PermissionContext } from "./rbac";

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
function from(table: string) {
  const predicates: Array<(row: Row) => boolean> = [];
  let limit = Infinity;
  const data = () => (tables[table] ?? []).filter(row => predicates.every(predicate => predicate(row))).slice(0, limit);
  const query = {
    select: () => query,
    eq: (key: string, value: unknown) => { predicates.push(row => row[key] === value); return query; },
    limit: (value: number) => { limit = value; return query; },
    maybeSingle: async () => ({ data: data()[0] ?? null, error: null }),
    then: <T>(resolve: (value: { data: Row[]; error: null }) => T) => Promise.resolve({ data: data(), error: null }).then(resolve),
  };
  return query;
}
const context: PermissionContext = { userId: "actor", companyId: "company", dossierId: "allowed", scope: "comptable_pro" };

describe("financial read authorization", () => {
  beforeEach(() => {
    tables = {
      companies: [{ id: "company", user_id: "owner", user_type: "fiduciaire", plan: "comptable_pro" }],
      dossiers: [{ id: "allowed", fiduciaire_user_id: "owner" }, { id: "denied", fiduciaire_user_id: "owner" }],
      cabinets: [],
      user_memberships: [{ id: "membership", user_id: "actor", company_id: "company", status: "active", role_name: "collaborateur", dossier_scope: ["allowed"], access_scope: "comptable_pro_only" }],
      role_permissions: [{ id: "invoice-read", role_name: "collaborateur", resource: "invoice", action: "read" }, { id: "accounting-read", role_name: "collaborateur", resource: "accounting", action: "read" }],
      membership_permissions: [],
    };
    mocks.createAdminClient.mockReturnValue({ from });
  });

  it("permits the owner in their own company and dossier", async () => {
    expect(await can({ ...context, userId: "owner" }, "invoice", "read")).toBe(true);
  });
  it("permits an authorized collaborator to read their assigned dossier", async () => {
    expect(await can(context, "invoice", "read")).toBe(true);
    expect(await can(context, "accounting", "read")).toBe(true);
  });
  it("denies a different dossier even when owned by the same cabinet", async () => {
    expect(await can({ ...context, dossierId: "denied" }, "invoice", "read")).toBe(false);
  });
  it("denies suspended memberships", async () => {
    tables.user_memberships[0].status = "suspended";
    expect(await can(context, "invoice", "read")).toBe(false);
  });
  it("denies a company for which the actor has no membership", async () => {
    expect(await can({ ...context, companyId: "other-company", dossierId: null }, "invoice", "read")).toBe(false);
  });
  it("respects a revoked individual read permission", async () => {
    tables.membership_permissions.push({ membership_id: "membership", resource: "accounting", action: "read", is_granted: false });
    expect(await can(context, "accounting", "read")).toBe(false);
  });
  it("does not allow a business-only collaborator into dossier data", async () => {
    tables.user_memberships[0].access_scope = "business_only";
    expect(await can(context, "invoice", "read")).toBe(false);
  });
  it("lets an auditor read permitted records without granting creation", async () => {
    tables.user_memberships[0].role_name = "read_auditor";
    tables.role_permissions = [{ id: "auditor", role_name: "read_auditor", resource: "invoice", action: "read" }];
    expect(await can(context, "invoice", "read")).toBe(true);
    expect(await can(context, "invoice", "create")).toBe(false);
  });
});
