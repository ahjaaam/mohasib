import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ admin: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
import { searchInvoices } from "./invoice-search.server";

type Row = Record<string, any>;
let tables: Record<string, Row[]>;
let failTable: string | null;
function from(table: string) {
  const filters: Array<(row: Row) => boolean> = [];
  const orders: Array<{ key: string; ascending: boolean }> = [];
  let start = 0, end = Infinity;
  const builder = {
    select: () => builder,
    eq: (key: string, value: unknown) => { filters.push(row => row[key] === value); return builder; },
    is: (key: string, value: unknown) => { filters.push(row => (row[key] ?? null) === value); return builder; },
    gte: (key: string, value: string) => { filters.push(row => row[key] >= value); return builder; },
    lte: (key: string, value: string) => { filters.push(row => row[key] <= value); return builder; },
    ilike: (key: string, pattern: string) => {
      let regex = "^";
      for (let i = 0; i < pattern.length; i++) {
        let char = pattern[i];
        if (char === "\\") { char = pattern[++i]; regex += char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
        else regex += char === "%" ? ".*" : char === "_" ? "." : char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }
      const matcher = new RegExp(regex + "$", "i");
      filters.push(row => matcher.test(row[key])); return builder;
    },
    order: (key: string, options?: { ascending?: boolean }) => { orders.push({ key, ascending: options?.ascending !== false }); return builder; },
    range: (from: number, to: number) => { start = from; end = to; return builder; },
    then: <T>(resolve: (value: { data: Row[] | null; error: { message: string } | null }) => T) => {
      const rows = (tables[table] ?? []).filter(row => filters.every(filter => filter(row)));
      rows.sort((a, b) => {
        for (const { key, ascending } of orders) {
          const diff = String(a[key]).localeCompare(String(b[key]));
          if (diff) return ascending ? diff : -diff;
        }
        return 0;
      });
      return Promise.resolve(failTable === table ? { data: null, error: { message: "Unavailable" } } : { data: rows.slice(start, end + 1), error: null }).then(resolve);
    },
  };
  return builder;
}
function invoice(id: string, extra: Row = {}): Row {
  return { id, user_id: "owner", dossier_id: null, invoice_type: "facture", status: "sent", client_id: "adidas", clients: { name: "ADIDAS LLC" }, invoice_number: `FAC-${id}`, issue_date: "2026-09-15", due_date: "2026-10-15", total: 7200, currency: "MAD", ...extra };
}
const scope = { ownerId: "owner", dossierId: null };
beforeEach(() => {
  vi.clearAllMocks(); failTable = null;
  tables = { clients: [{ id: "adidas", name: "ADIDAS LLC", user_id: "owner", dossier_id: null }], invoices: [] };
  mocks.admin.mockReturnValue({ from });
});

describe("scoped invoice lookup", () => {
  it("finds an old client invoice beyond 20 recent records and returns its actionable ID and links", async () => {
    tables.invoices = Array.from({ length: 30 }, (_, i) => invoice(`recent-${i}`, { issue_date: "2026-10-01" }));
    tables.invoices.push(invoice("old"));
    const result = await searchInvoices({ client_name: "adidas", date_from: "2026-09-01", date_to: "2026-09-30" }, scope);
    expect(result).toMatchObject({ statut: "ok", displayed_count: 1, next_offset: null, factures: [{ id: "old", numero: "FAC-old", lien: "/factures/old", lien_pdf: "/api/invoices/old/pdf?preview=1" }] });
  });
  it("paginates deterministically with an extra row and no false claim of exhaustiveness", async () => {
    tables.invoices = Array.from({ length: 25 }, (_, i) => invoice(String(i).padStart(2, "0")));
    const first = await searchInvoices({ limit: 20 }, scope);
    const second = await searchInvoices({ limit: 20, offset: 20 }, scope);
    expect(first).toMatchObject({ displayed_count: 20, next_offset: 20, truncated: true });
    expect(second).toMatchObject({ displayed_count: 5, next_offset: null, truncated: true });
    expect(new Set([...first.factures!, ...second.factures!].map(row => row.id)).size).toBe(25);
    expect(first.factures?.[0].id).toBe("24");
  });
  it("matches exact references case-insensitively and keeps LIKE wildcards literal", async () => {
    tables.invoices = [invoice("1", { invoice_number: "FAC_100%" }), invoice("2", { invoice_number: "FACX1000" }), invoice("3", { invoice_number: "FAC_100%-extra" })];
    expect((await searchInvoices({ invoice_number: "fac_100%" }, scope)).factures?.map(row => row.id)).toEqual(["1"]);
    expect((await searchInvoices({ number_contains: "_100%" }, scope)).factures?.map(row => row.id)).toEqual(["3", "1"]);
  });
  it("checks both date boundaries and partial payment status", async () => {
    tables.invoices = [invoice("1", { issue_date: "2026-09-01", status: "partiellement_payee" }), invoice("2", { issue_date: "2026-09-30", status: "partiellement_payee" }), invoice("3", { issue_date: "2026-10-01", status: "partiellement_payee" }), invoice("4")];
    expect((await searchInvoices({ date_from: "2026-09-01", date_to: "2026-09-30", status: "partiellement_payee" }, scope)).factures?.map(row => row.id)).toEqual(["2", "1"]);
  });
  it("does not choose between ambiguous clients", async () => {
    tables.clients.push({ id: "adidas2", name: "ADIDAS Maroc", user_id: "owner", dossier_id: null });
    tables.invoices = [invoice("1")];
    expect(await searchInvoices({ client_name: "Adidas" }, scope)).toMatchObject({ statut: "ambiguous_client", clients: [{ id: "adidas" }, { id: "adidas2" }] });
    expect((await searchInvoices({ client_name: "ADIDAS LLC" }, scope)).factures).toHaveLength(1);
  });
  it("never falls back to every invoice when a client is missing", async () => {
    tables.invoices = [invoice("1")];
    expect(await searchInvoices({ client_name: "Unknown" }, scope)).toMatchObject({ statut: "client_not_found", factures: [] });
  });
  it("isolates owner/business/dossier records and preserves actual currencies", async () => {
    tables.invoices = [invoice("business"), invoice("foreign", { user_id: "other" }), invoice("dossier", { dossier_id: "dossier", currency: "EUR" }), invoice("wrong-owner", { dossier_id: "dossier", user_id: "other" }), invoice("credit", { invoice_type: "avoir_client" })];
    expect((await searchInvoices({}, scope)).factures?.map(row => row.id)).toEqual(["business"]);
    const result = await searchInvoices({}, { ownerId: "owner", dossierId: "dossier" });
    expect(result.factures).toMatchObject([{ id: "dossier", devise: "EUR", lien: "/comptable-pro/dossiers/dossier/factures/dossier" }]);
  });
  it("searches every client page and excludes clients belonging to another scope", async () => {
    tables.clients = Array.from({ length: 501 }, (_, i) => ({ id: `c${String(i).padStart(3, "0")}`, name: i === 500 ? "Café Atlas" : `Client ${i}`, user_id: "owner", dossier_id: null }));
    tables.clients.push({ id: "foreign", name: "Café Atlas", user_id: "other", dossier_id: null });
    tables.invoices = [invoice("1", { client_id: "c500" })];
    expect((await searchInvoices({ client_name: "cafe atlas" }, scope)).factures).toHaveLength(1);
  });
  it.each([{ date_from: "2026-02-30" }, { date_from: "2026-09-30", date_to: "2026-09-01" }, { status: "invented" }, { offset: -1 }, { limit: -2 }, { limit: 1.5 }, { invoice_number: "A", number_contains: "A" }])("rejects invalid filters: %j", async input => {
    await expect(searchInvoices(input, scope)).rejects.toThrow();
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("reports an unavailable query separately from an empty result", async () => {
    expect(await searchInvoices({}, scope)).toMatchObject({ statut: "empty", next_offset: null, factures: [] });
    failTable = "invoices";
    await expect(searchInvoices({}, scope)).rejects.toThrow("chargées");
    failTable = "clients";
    await expect(searchInvoices({ client_name: "Adidas" }, scope)).rejects.toThrow("chargés");
  });
});
