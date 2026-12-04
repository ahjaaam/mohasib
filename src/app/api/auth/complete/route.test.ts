import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), getAccountApprovalStatus: vi.fn(), signOut: vi.fn(), refreshSession: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: mocks }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/account-approval", () => ({ getAccountApprovalStatus: mocks.getAccountApprovalStatus }));
vi.mock("@/lib/social-auth", async () => import("../../../../lib/social-auth"));
import { POST } from "./route";

const profile = { full_name: "Sam", company: "Cabinet Sam", phone: "+212600000000", user_type: "fiduciaire", account_mode: "full", role: "Comptable", organization_size: "1", monthly_volume: "1–10", needs: ["Gestion multi-dossiers"], other_need: "" };
function request(body: unknown = profile, origin = "https://app.mohasibai.com") {
  return new Request("https://app.mohasibai.com/api/auth/complete", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
}
describe("social signup completion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: "current-user", app_metadata: { providers: ["azure"] }, user_metadata: {} } } });
    mocks.rpc.mockResolvedValue({ error: null });
    mocks.getAccountApprovalStatus.mockResolvedValue("approved");
    mocks.refreshSession.mockResolvedValue({ error: null });
  });
  it("authenticates requests and rejects cross-origin writes", async () => {
    expect((await POST(request(profile, "https://evil.test"))).status).toBe(403);
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    expect((await POST(request())).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("rejects incomplete profile data and incompatible account choices", async () => {
    for (const body of [{ ...profile, phone: "" }, { ...profile, account_mode: "invoicing" }, { ...profile, needs: [] }, { ...profile, needs: ["Autre"], other_need: "" }]) {
      expect((await POST(request(body))).status).toBe(400);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("persists only the current user's profile and opens the correct workspace", async () => {
    const response = await POST(request({ ...profile, user_id: "someone-else", plan: "enterprise" }));
    expect(await response.json()).toEqual({ redirectTo: "/comptable-pro" });
    expect(mocks.rpc).toHaveBeenCalledWith("complete_social_signup", { p_user_id: "current-user", p_profile: profile });
    expect(mocks.refreshSession).toHaveBeenCalled();
  });
  it("saves package intent without granting a paid subscription", async () => {
    const selected = { ...profile, requested_package: "custom", billing_period: "yearly" };
    expect((await POST(request(selected))).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("complete_social_signup", { p_user_id: "current-user", p_profile: selected });
    expect((await POST(request({ ...profile, requested_package: "business" }))).status).toBe(400);
  });
  it("keeps pending and rejected accounts out of the application", async () => {
    for (const status of ["pending", "rejected"]) {
      mocks.getAccountApprovalStatus.mockResolvedValue(status);
      expect(await (await POST(request())).json()).toEqual({ redirectTo: "/en-attente" });
    }
    expect(mocks.signOut).toHaveBeenCalledTimes(2);
    expect(mocks.refreshSession).not.toHaveBeenCalled();
  });
  it("does not allow onboarding to rewrite an existing profile", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "existing", app_metadata: { providers: ["google"], social_signup_complete: true }, user_metadata: {} } } });
    expect((await POST(request())).status).toBe(409);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("reports persistence failures without redirecting into the app", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "SQL_ERROR" } });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST(request())).status).toBe(500);
    expect(mocks.refreshSession).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
