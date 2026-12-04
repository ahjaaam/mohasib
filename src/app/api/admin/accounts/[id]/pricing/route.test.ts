import { beforeEach, describe, expect, it, vi } from "vitest";
import { newPackageQuote } from "../../../../../../lib/admin-packages";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), from: vi.fn(), audit: vi.fn(), single: vi.fn(), update: vi.fn(), write: vi.fn() }));
vi.mock("@/lib/admin-api", () => ({ requireAdminApi: mocks.auth, logAdminAudit: mocks.audit }));
vi.mock("@/lib/admin-packages", async () => import("../../../../../../lib/admin-packages"));
import { POST } from "./route";
const params = { params: Promise.resolve({ id: "account" }) };
const request = (body: unknown) => new Request("http://localhost/api/admin/accounts/account/pricing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); mocks.auth.mockResolvedValue({ user: { email: "admin@example.com" }, admin: { from: mocks.from } });
  mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: mocks.single }) }), update: mocks.update });
  mocks.update.mockReturnValue({ eq: mocks.write }); mocks.write.mockResolvedValue({ error: null });
  mocks.single.mockResolvedValue({ data: { id: "account", raison_sociale: "Legacy company", pricing_configuration: { audience: "cabinet" }, quoted_monthly_mad: 899 }, error: null });
});
describe("saved admin offers", () => {
  it("requires authorization before reading a company", async () => {
    mocks.auth.mockResolvedValue({ response: new Response(null, { status: 404 }) });
    expect((await POST(request(newPackageQuote("business")), params)).status).toBe(404); expect(mocks.from).not.toHaveBeenCalled();
  });
  it("stages a canonical offer without changing active plans, rights or subscription amounts", async () => {
    expect((await POST(request({ ...newPackageQuote("business"), monthly: 1 }), params)).status).toBe(200);
    expect(mocks.update).toHaveBeenCalledWith({ pricing_configuration: newPackageQuote("business"), quoted_monthly_mad: 690 });
    expect(mocks.from.mock.calls.map(call => call[0])).toEqual(["companies", "companies"]);
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ oldValues: expect.objectContaining({ quoted_monthly_mad: 899 }) }));
  });
  it("rejects invalid custom offers without writing", async () => {
    expect((await POST(request({ ...newPackageQuote("custom"), monthly: -1 }), params)).status).toBe(400); expect(mocks.update).not.toHaveBeenCalled();
  });
  it("does not report a failed save as success", async () => {
    mocks.write.mockResolvedValue({ error: { message: "offline" } });
    expect((await POST(request(newPackageQuote("business")), params)).status).toBe(500); expect(mocks.audit).not.toHaveBeenCalled();
  });
});
