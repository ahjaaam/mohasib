import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  authorizePermission: vi.fn(),
  getCustomerReceivables: vi.fn(),
  resolveAccountOwnerId: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => mocks);
vi.mock("@/lib/api-permissions", () => mocks);
vi.mock("@/lib/customer-receivables.server", () => mocks);
vi.mock("@/lib/account-owner", () => mocks);
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));
vi.mock("@/lib/request-meta", () => ({ getRequestMeta: vi.fn() }));
vi.mock("@/lib/customer-receivables", () => import("../../../lib/customer-receivables"));
vi.mock("@/lib/bank-workspace", () => import("../../../lib/bank-workspace"));

import { GET } from "./route";

const linked = "00000000-0000-0000-0000-000000000001";
const suggested = "00000000-0000-0000-0000-000000000002";
const foreign = "00000000-0000-0000-0000-000000000003";
const outside = "00000000-0000-0000-0000-000000000004";
const manual = "00000000-0000-0000-0000-000000000005";
const base = {
  user_id: "owner", dossier_id: null, type: "income", amount: 100, currency: "MAD", date: "2025-11-04",
};
const tables: Record<string, Array<Record<string, unknown>>> = {
  transactions: [
    { ...base, id: linked, amount: 50, description: "Acompte", invoice_id: "invoice-1" },
    { ...base, id: suggested, description: "VIR Client Atlas", bank_reference: "FA-002" },
    { ...base, id: foreign, description: "FA-002", currency: "EUR" },
    { ...base, id: outside, user_id: "other", description: "FA-002" },
    { ...base, id: manual, type: "expense", description: "Déplacement" },
  ],
  invoice_payments: [{
    id: "payment-1", transaction_id: linked, montant: 50, invoice_id: "invoice-1", allocation_status: "confirmed",
  }],
  invoices: [{ id: "invoice-1", invoice_number: "FA-001", issue_date: "2025-11-01", clients: { name: "Client Atlas" } }],
  receipts: [{ id: "receipt-1", file_name: "Ticket.pdf", transaction_id: manual, document_area: "supporting_document" }],
};

function select(table: string) {
  let rows = tables[table];
  const query = {
    eq(field: string, value: unknown) { rows = rows.filter(row => row[field] === value); return query; },
    in(field: string, values: unknown[]) { rows = rows.filter(row => values.includes(row[field])); return query; },
    is(field: string, value: unknown) { return query.eq(field, value); },
    order() { return query; },
    limit(count: number) { rows = rows.slice(0, count); return query; },
    then(resolve: (result: { data: typeof rows }) => void) { resolve({ data: rows }); },
  };
  return query;
}

describe("transaction reconciliation previews", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.createClient.mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: { id: "member" } } }) },
      from: (table: string) => ({ select: () => select(table) }),
    });
    mocks.resolveAccountOwnerId.mockResolvedValue("owner");
    mocks.authorizePermission.mockResolvedValue({ response: null });
    mocks.getCustomerReceivables.mockResolvedValue({
      invoices: [{ id: "invoice-2", invoice_number: "FA-002", issue_date: "2025-11-01",
        remaining: 100, total: 100, received: 0, clients: { name: "Client Atlas" } }],
    });
  });

  it("returns existing links and a read-only suggestion in the active workspace", async () => {
    const ids = [linked, suggested, foreign, outside, manual].join(",");
    const response = await GET(new NextRequest(`http://localhost/api/payment-allocations?transaction_ids=${ids}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.authorizePermission).toHaveBeenCalledWith("accounting", "read");
    expect(mocks.getCustomerReceivables).toHaveBeenCalledTimes(1);
    const { movements } = await response.json();
    expect(movements).toHaveLength(4);
    expect(movements).toMatchObject([
      { transaction: { id: linked }, remaining: 0, allocations: [{ label: "FA-001 · Client Atlas", amount: 50 }],
        linked_documents: [], suggestion: null },
      { transaction: { id: suggested }, remaining: 100, suggestion: { document_id: "invoice-2", label: "FA-002", remaining: 100 } },
      { transaction: { id: foreign }, can_match: false, suggestion: null },
      { transaction: { id: manual }, can_match: true, linked_documents: [{ document_id: "receipt-1", amount: null }], suggestion: null },
    ]);
    expect(movements[1]).not.toHaveProperty("candidates");
  });

  it("keeps the single-movement candidate list available for manual matching", async () => {
    const response = await GET(new NextRequest(`http://localhost/api/payment-allocations?transaction_id=${suggested}`));
    expect(response.status).toBe(200);
    expect(mocks.authorizePermission).toHaveBeenCalledWith("accounting", "create", { dossierId: null });
    expect(await response.json()).toMatchObject({
      suggested_document_id: "invoice-2",
      candidates: [{ document_id: "invoice-2", remaining: 100 }],
    });
  });
});
