import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), createAdminClient: vi.fn(), resolveOwner: vi.fn(), can: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createAdminClient }));
vi.mock("@/lib/account-owner", () => ({ resolveAccountOwnerId: mocks.resolveOwner }));
vi.mock("@/lib/rbac", () => ({ can: mocks.can }));
import { getCustomerReceivables } from "./customer-receivables.server";

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let failingTable: string | null;
let financialReads: string[];
let queries: Array<{ table: string; filters: Array<[string, unknown]> }>;
function from(table: string) {
  const filters: Array<[string, unknown]> = [];
  const predicates: Array<(row: Row) => boolean> = [];
  let start = 0;
  let end = Infinity;
  queries.push({ table, filters });
  if (table === "invoices" || table === "invoice_payments") financialReads.push(table);
  const result = () => ({ data: (tables[table] ?? []).filter(row => predicates.every(predicate => predicate(row))).slice(start, end + 1), error: table === failingTable ? { message: "database failure" } : null });
  const query = {
    select: () => query,
    eq: (key: string, value: unknown) => { filters.push([key, value]); predicates.push(row => row[key] === value); return query; },
    is: (key: string, value: unknown) => { filters.push([key, value]); predicates.push(row => row[key] === value); return query; },
    in: (key: string, values: unknown[]) => { predicates.push(row => values.includes(row[key])); return query; },
    order: () => query,
    range: (first: number, last: number) => { start = first; end = last; return query; },
    maybeSingle: async () => { const response = result(); return { ...response, data: response.data[0] ?? null }; },
    then: <T>(resolve: (value: ReturnType<typeof result>) => T) => Promise.resolve(result()).then(resolve),
  };
  return query;
}
function invoice(id = "invoice-1"): Row {
  return { id, user_id: "owner", dossier_id: null, client_id: "client", invoice_number: id, invoice_type: "facture", linked_invoice_id: null, issue_date: "2026-01-01", due_date: "2026-02-01", total: 100, currency: "MAD", status: "sent" };
}

describe("authorized customer receivables service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers().setSystemTime(new Date("2026-10-30T12:00:00Z"));
    tables = { companies: [{ id: "company", user_id: "owner" }], user_memberships: [], dossiers: [{ id: "allowed-dossier", fiduciaire_user_id: "owner" }], invoices: [invoice()], invoice_payments: [] };
    failingTable = null; financialReads = []; queries = [];
    mocks.resolveOwner.mockResolvedValue("owner");
    mocks.can.mockResolvedValue(true);
    mocks.createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "actor" } }, error: null }) }, from });
    mocks.createAdminClient.mockReturnValue({ from: (table: string) => {
      if (["invoices", "invoice_payments"].includes(table)) throw new Error("Financial data must use user RLS");
      return from(table);
    } });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("requires a signed-in actor before accessing business data", async () => {
    mocks.createClient.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null } }) }, from });
    expect(await getCustomerReceivables()).toMatchObject({ status: "forbidden" });
    expect(queries).toEqual([]);
  });

  it.each(["invoice", "accounting"])("does not read evidence without %s read permission", async (denied) => {
    mocks.can.mockImplementation(async (_context, resource) => resource !== denied);
    expect(await getCustomerReceivables()).toMatchObject({ status: "forbidden" });
    expect(financialReads).toEqual([]);
  });

  it("passes actor, company, dossier and access scope to authorization", async () => {
    await getCustomerReceivables("allowed-dossier");
    expect(mocks.can).toHaveBeenCalledWith({ userId: "actor", companyId: "company", dossierId: "allowed-dossier", scope: "comptable_pro" }, "invoice", "read");
  });

  it("rejects another owner's dossier before retrieving financial records", async () => {
    expect(await getCustomerReceivables("foreign-dossier")).toMatchObject({ status: "forbidden" });
    expect(financialReads).toEqual([]);
  });

  it("rejects a collaborator's denied dossier without querying financial records", async () => {
    mocks.can.mockResolvedValue(false);
    expect(await getCustomerReceivables("allowed-dossier")).toMatchObject({ status: "forbidden" });
    expect(financialReads).toEqual([]);
  });

  it.each([null, "allowed-dossier"])("prevents portal members from escaping their assigned dossier (%s)", async (requested) => {
    tables.user_memberships = [{ user_id: "actor", status: "active", role_name: "client_portal", dossier_id: "portal-dossier" }];
    expect(await getCustomerReceivables(requested)).toMatchObject({ status: "forbidden" });
    expect(financialReads).toEqual([]);
  });

  it("keeps other companies and dossiers out of the business balance", async () => {
    tables.invoices.push({ ...invoice("foreign"), user_id: "other-owner" }, { ...invoice("dossier"), dossier_id: "allowed-dossier" });
    const result = await getCustomerReceivables();
    expect(result).toMatchObject({ status: "ok", outstanding: 100, invoice_count: 1 });
  });

  it("returns unavailable, without a financial zero, when invoice retrieval fails", async () => {
    failingTable = "invoices";
    const result = await getCustomerReceivables();
    expect(result).toMatchObject({ status: "unavailable" });
    expect(result).not.toHaveProperty("outstanding");
  });

  it("returns unavailable when payment evidence cannot be loaded", async () => {
    failingTable = "invoice_payments";
    expect(await getCustomerReceivables()).toMatchObject({ status: "unavailable" });
  });

  it("loads invoice pages past the API's first page", async () => {
    tables.invoices = Array.from({ length: 501 }, (_, index) => invoice(`invoice-${index}`));
    expect(await getCustomerReceivables()).toMatchObject({ invoice_count: 501, outstanding: 50_100 });
    expect(financialReads.filter(table => table === "invoices")).toHaveLength(2);
  });

  it("loads all pages of confirmed payment evidence without adding cached invoice values", async () => {
    tables.invoices = [{ ...invoice(), total: 1000, montant_recu: 900 }];
    tables.invoice_payments = Array.from({ length: 501 }, (_, index) => ({
      id: `payment-${index}`, invoice_id: "invoice-1", company_id: "company", dossier_id: null, montant: 1,
      date_paiement: "2026-01-02", allocation_status: "confirmed", payment_type: "encaissement",
    }));
    expect(await getCustomerReceivables()).toMatchObject({ outstanding: 499 });
    expect(financialReads.filter(table => table === "invoice_payments")).toHaveLength(2);
  });
});
