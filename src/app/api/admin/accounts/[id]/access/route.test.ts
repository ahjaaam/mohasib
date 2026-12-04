import { beforeEach, describe, expect, it, vi } from "vitest";
import { newPackageQuote } from "../../../../../../lib/admin-packages";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), rpc: vi.fn(), from: vi.fn(), audit: vi.fn(), single: vi.fn() }));
vi.mock("@/lib/admin-api", () => ({ requireAdminApi: mocks.auth, logAdminAudit: mocks.audit }));
vi.mock("@/lib/admin-packages", async () => import("../../../../../../lib/admin-packages"));
vi.mock("@/lib/subscription-dates", async () => import("../../../../../../lib/subscription-dates"));
import { POST } from "./route";
const params = { params: Promise.resolve({ id: "account" }) };
const request = (body: unknown) => new Request("http://localhost/api/admin/accounts/account/access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.clearAllMocks(); mocks.auth.mockResolvedValue({ user: { email: "admin@example.com" }, admin: { from: mocks.from, rpc: mocks.rpc } });
  mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: mocks.single }) }) });
  mocks.single.mockResolvedValue({ data: { plan: "free", subscription_status: "free", pricing_configuration: newPackageQuote("business") }, error: null });
  mocks.rpc.mockResolvedValue({ data: "subscription", error: null });
});
describe("admin access transitions", () => {
  it("authorizes before reading accounts or transitioning", async () => {
    mocks.auth.mockResolvedValue({ response: new Response(null, { status: 404 }) });
    expect((await POST(request({}), params)).status).toBe(404); expect(mocks.from).not.toHaveBeenCalled(); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("applies the saved Business catalogue quote atomically at the annual price", async () => {
    expect((await POST(request({ status: "active", billing_period: "annual", ends_at: "2099-11-01" }), params)).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("admin_transition_account", expect.objectContaining({ p_amount: 6624, p_plan: "business", p_limits: expect.objectContaining({ users: 3, ocr: 400 }), p_payment_confirmed: false }));
  });
  it("blocks active access without a saved paid offer", async () => {
    mocks.single.mockResolvedValue({ data: { pricing_configuration: null } });
    expect((await POST(request({ status: "active", billing_period: "monthly", ends_at: "2099-11-01" }), params)).status).toBe(400); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("does not count access as a payment without verification details", async () => {
    expect((await POST(request({ status: "active", billing_period: "monthly", ends_at: "2099-11-01", payment_confirmed: "true" }), params)).status).toBe(400); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("surfaces a failed transaction and does not log success", async () => {
    mocks.rpc.mockResolvedValue({ error: { message: "quote changed" } });
    expect((await POST(request({ status: "active", billing_period: "monthly", ends_at: "2099-11-01" }), params)).status).toBe(400); expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("applies free entitlements without requiring a paid quote", async () => {
    expect((await POST(request({ status: "free", billing_period: "monthly" }), params)).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("admin_transition_account", expect.objectContaining({ p_status: "free", p_amount: 0, p_limits: expect.objectContaining({ ocr: 0, bank: false, users: 1 }) }));
  });
});
