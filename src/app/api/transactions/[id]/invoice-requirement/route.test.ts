import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(), authorizePermission: vi.fn(), logAudit: vi.fn(), getRequestMeta: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/api-permissions", () => ({ authorizePermission: mocks.authorizePermission }));
vi.mock("@/lib/audit", () => ({ logAudit: mocks.logAudit }));
vi.mock("@/lib/request-meta", () => ({ getRequestMeta: mocks.getRequestMeta }));
vi.mock("@/lib/bank-workspace", async () => import("../../../../../lib/bank-workspace"));
import { POST } from "./route";

const transaction = {
  id: "tx-1", dossier_id: "dossier-1", type: "expense", category: "Banque",
  description: "Commission", invoice_not_required: false,
};
let row: typeof transaction | null;
let changed: { id: string; updated_at: string } | null;
let update: ReturnType<typeof vi.fn>;
let authenticated: boolean;

beforeEach(() => {
  vi.clearAllMocks();
  row = { ...transaction };
  changed = { id: transaction.id, updated_at: "2026-11-27T10:00:00Z" };
  authenticated = true;
  update = vi.fn();
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    update: update.mockReturnThis(),
    maybeSingle: vi.fn().mockImplementation(async () => ({ data: update.mock.calls.length ? changed : row, error: null })),
  };
  mocks.createClient.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: authenticated ? { id: "user-1", email: "test@example.com" } : null } }) },
    from: () => query,
  });
  mocks.authorizePermission.mockResolvedValue({ response: null });
  mocks.getRequestMeta.mockReturnValue({});
});

function request(body: unknown = { invoiceNotRequired: true }) {
  return POST(new NextRequest("http://localhost/api/transactions/tx-1/invoice-requirement", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }), { params: Promise.resolve({ id: "tx-1" }) });
}

describe("transaction invoice requirement review", () => {
  it("requires authentication", async () => {
    authenticated = false;
    expect((await request()).status).toBe(401);
    expect(update).not.toHaveBeenCalled();
  });

  it("requires permission in the transaction dossier", async () => {
    mocks.authorizePermission.mockResolvedValue({ response: new Response(null, { status: 403 }) });
    expect((await request()).status).toBe(403);
    expect(mocks.authorizePermission).toHaveBeenCalledWith("accounting", "create", { dossierId: "dossier-1" });
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects missing transactions and malformed choices", async () => {
    row = null;
    expect((await request()).status).toBe(404);
    row = { ...transaction };
    expect((await request({ invoiceNotRequired: "true" })).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  it("rejects invoice exemptions for purchases", async () => {
    row = { ...transaction, category: "Achats" };
    expect((await request()).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  it("records verification without changing accounting or VAT approval", async () => {
    const response = await request();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ invoiceNotRequired: true, updatedAt: changed?.updated_at });
    expect(update).toHaveBeenCalledExactlyOnceWith({ invoice_not_required: true });
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityId: transaction.id, changedFields: ["invoice_not_required"],
      oldValues: { invoice_not_required: false }, newValues: { invoice_not_required: true },
    }));
  });

  it("allows removing an exemption even after a category change", async () => {
    row = { ...transaction, category: "Achats", invoice_not_required: true };
    expect((await request({ invoiceNotRequired: false })).status).toBe(200);
    expect(update).toHaveBeenCalledExactlyOnceWith({ invoice_not_required: false });
  });

  it("reports a concurrent transaction change without claiming success", async () => {
    changed = null;
    expect((await request()).status).toBe(409);
    expect(mocks.logAudit).not.toHaveBeenCalled();
  });
});
