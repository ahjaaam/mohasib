import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), single: vi.fn(), update: vi.fn(), send: vi.fn(), eq: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc, from: mocks.from }) }));
vi.mock("@/lib/lead-notifications", () => ({ sendLeadNotification: mocks.send }));
vi.mock("@/lib/onboarding", async () => import("./onboarding"));
vi.mock("@/lib/public-urls", () => ({ appUrl: (path: string) => `https://app.example.test${path}` }));
import { notifyStalledOnboarding } from "./onboarding-notifications";
const attempt = { id: "attempt", step: 3, updated_at: new Date(Date.now() - 60 * 60_000).toISOString(), profile: { full_name: "Sam", email: "sam@example.test", phone: "+212600000000", company: "Test SARL", requested_package: "business", billing_period: "yearly", needs: ["Achats et OCR"] } };
describe("incomplete onboarding notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rpc.mockResolvedValue({ data: [attempt], error: null });
    mocks.single.mockResolvedValue({ data: { updated_at: attempt.updated_at, completed_at: null }, error: null });
    mocks.eq.mockResolvedValue({ error: null });
    mocks.update.mockReturnValue({ eq: mocks.eq });
    mocks.from.mockReturnValue({ select: () => ({ eq: () => ({ single: mocks.single }) }), update: mocks.update });
    mocks.send.mockResolvedValue({ skipped: false });
  });
  it("includes the last step, saved details and retry idempotency key", async () => {
    expect(await notifyStalledOnboarding()).toEqual({ sent: 1 });
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ email: "sam@example.test", subject: "Étape 3/3 · Votre activité", idempotencyKey: "onboarding-stalled/attempt", message: expect.stringContaining("business") }));
    expect(mocks.update).toHaveBeenCalledWith({ notified_at: expect.any(String) });
  });
  it("skips visitors who completed or resumed since the batch was claimed", async () => {
    for (const current of [{ completed_at: new Date().toISOString(), updated_at: attempt.updated_at }, { completed_at: null, updated_at: new Date().toISOString() }]) {
      mocks.single.mockResolvedValue({ data: current, error: null });
      expect(await notifyStalledOnboarding()).toEqual({ sent: 0 });
    }
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps unconfigured deliveries retryable", async () => {
    mocks.send.mockResolvedValue({ skipped: true });
    expect(await notifyStalledOnboarding()).toEqual({ sent: 0 });
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it("does not mark failed deliveries as sent", async () => {
    mocks.send.mockRejectedValue(new Error("delivery unavailable"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await notifyStalledOnboarding()).toEqual({ sent: 0 });
    expect(mocks.update).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
