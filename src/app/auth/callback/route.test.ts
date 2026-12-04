import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ exchangeCodeForSession: vi.fn(), getUser: vi.fn(), signOut: vi.fn(), getAccountApprovalStatus: vi.fn(), logAudit: vi.fn(), resolveClientPortalRedirect: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: mocks }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/account-approval", () => ({ getAccountApprovalStatus: mocks.getAccountApprovalStatus }));
vi.mock("@/lib/audit", () => ({ logAudit: mocks.logAudit }));
vi.mock("@/lib/request-meta", () => ({ getRequestMeta: () => ({}) }));
vi.mock("@/lib/team", () => ({ resolveClientPortalRedirect: mocks.resolveClientPortalRedirect }));
vi.mock("@/lib/social-auth", async () => import("../../../lib/social-auth"));
vi.mock("@/lib/signup-plans", async () => import("../../../lib/signup-plans"));
import { GET } from "./route";

describe("OAuth callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null });
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user", email: "sam@example.test", app_metadata: { providers: ["google"] }, user_metadata: {} } } });
    mocks.getAccountApprovalStatus.mockResolvedValue("approved");
    mocks.resolveClientPortalRedirect.mockResolvedValue(null);
    mocks.logAudit.mockResolvedValue(undefined);
    const query = { select: () => query, eq: () => query, then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [] }).then(resolve) };
    mocks.from.mockReturnValue(query);
  });
  it("preserves the selected package and billing period", async () => {
    const response = await GET(new Request("https://app.mohasibai.com/auth/callback?code=valid&plan=business&billing=yearly"));
    const destination = new URL(response.headers.get("location")!);
    expect(destination.searchParams.get("plan")).toBe("business");
    expect(destination.searchParams.get("billing")).toBe("yearly");
  });
  it("routes new users to profile completion with their signup choices", async () => {
    const response = await GET(new Request("https://app.mohasibai.com/auth/callback?code=valid&user_type=fiduciaire&mode=full"));
    expect(response.headers.get("location")).toBe("https://app.mohasibai.com/auth/complete?user_type=fiduciaire&mode=full");
    expect(mocks.getAccountApprovalStatus).not.toHaveBeenCalled();
  });
  it("retains free invoicing mode", async () => {
    const response = await GET(new Request("https://facturation.mohasibai.com/auth/callback?code=valid&mode=invoicing"));
    expect(response.headers.get("location")).toContain("/auth/complete?user_type=entrepreneur&mode=invoicing");
  });
  it("signs out completed accounts waiting for approval", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user", app_metadata: { providers: ["azure"], social_signup_complete: true }, user_metadata: {} } } });
    mocks.getAccountApprovalStatus.mockResolvedValue("pending");
    const response = await GET(new Request("https://app.mohasibai.com/auth/callback?code=valid"));
    expect(response.headers.get("location")).toBe("https://app.mohasibai.com/en-attente");
    expect(mocks.signOut).toHaveBeenCalled();
  });
  it("returns existing accounts to their workspace without onboarding", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "user", app_metadata: { providers: ["google"] }, user_metadata: { phone: "0600000000", user_type: "fiduciaire" } } } });
    const response = await GET(new Request("https://app.mohasibai.com/auth/callback?code=valid"));
    expect(response.headers.get("location")).toBe("https://app.mohasibai.com/comptable-pro");
  });
  it("keeps cancelled consent on the error path", async () => {
    const response = await GET(new Request("https://app.mohasibai.com/auth/callback?error=access_denied"));
    expect(response.headers.get("location")).toBe("https://app.mohasibai.com/auth/erreur");
    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
  });
});
