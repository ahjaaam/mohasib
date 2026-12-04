import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn(), dispatch: vi.fn(), notify: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: mocks.from }) }));
vi.mock("@/lib/admin-notifications", () => ({ dispatchNotificationCampaign: mocks.dispatch }));
vi.mock("@/lib/onboarding-notifications", () => ({ notifyStalledOnboarding: mocks.notify }));
import { GET } from "./route";
describe("notification cron", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", "secret");
    const query = { select: () => query, eq: () => query, lte: () => query, limit: async () => ({ data: [], error: null }) };
    mocks.from.mockReturnValue(query);
    mocks.notify.mockResolvedValue({ sent: 2 });
  });
  it("requires cron authorization before reading contacts or sending mail", async () => {
    expect((await GET(new Request("https://app.example.test/api/cron/notifications"))).status).toBe(401);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.notify).not.toHaveBeenCalled();
  });
  it("processes incomplete signups through the existing daily job", async () => {
    const response = await GET(new Request("https://app.example.test/api/cron/notifications", { headers: { authorization: "Bearer secret" } }));
    expect(await response.json()).toMatchObject({ ok: true, onboarding: { sent: 2 } });
    expect(mocks.notify).toHaveBeenCalledTimes(1);
  });
  it("reports unavailable onboarding persistence for retry", async () => {
    mocks.notify.mockRejectedValue(new Error("database unavailable"));
    expect((await GET(new Request("https://app.example.test/api/cron/notifications", { headers: { authorization: "Bearer secret" } }))).status).toBe(503);
  });
});
