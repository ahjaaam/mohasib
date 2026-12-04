import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), checkRateLimit: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/onboarding", async () => import("../../../../lib/onboarding"));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mocks.checkRateLimit, getClientIp: () => "test-ip", tooManyRequests: () => new Response(null, { status: 429 }) }));
import { POST } from "./route";
const body = { id: "123e4567-e89b-42d3-a456-426614174000", token: "123e4567-e89b-42d3-a456-426614174001", revision: 1, step: 2, full_name: "Sam", email: "SAM@example.test", phone: "+212600000000", requested_package: "business", billing_period: "monthly", password: "never-save-this" };
const request = (value: unknown = body, origin = "https://app.mohasibai.com") => new NextRequest("https://app.mohasibai.com/api/onboarding/progress", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(value) });
describe("onboarding progress", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.rpc.mockResolvedValue({ error: null }); mocks.checkRateLimit.mockResolvedValue({ allowed: true }); });
  it("rejects foreign writes, invalid emails and malformed attempts", async () => {
    expect((await POST(request(body, "https://evil.test"))).status).toBe(403);
    for (const value of [{ ...body, email: "" }, { ...body, step: 4 }, { ...body, token: "guess" }, { ...body, revision: -1 }]) expect((await POST(request(value))).status).toBe(422);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("enforces rate limits", async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false });
    expect((await POST(request())).status).toBe(429);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("stores allowlisted fields and a hashed token, never a password", async () => {
    expect((await POST(request())).status).toBe(200);
    const [, args] = mocks.rpc.mock.calls[0];
    expect(args).toMatchObject({ p_id: body.id, p_token_hash: createHash("sha256").update(body.token).digest("hex"), p_step: 2, p_completed: false });
    expect(args.p_profile.email).toBe("sam@example.test");
    expect(JSON.stringify(args)).not.toContain(body.password);
    expect(JSON.stringify(args)).not.toContain(body.token);
  });
  it("passes completion and revision to the atomic database function", async () => {
    expect((await POST(request({ ...body, completed: true, revision: 9 }))).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("save_onboarding_progress", expect.objectContaining({ p_completed: true, p_revision: 9 }));
  });
  it("reports unavailable persistence instead of pretending progress was saved", async () => {
    mocks.rpc.mockResolvedValue({ error: { code: "DB_FAILURE" } });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await POST(request())).status).toBe(503);
    log.mockRestore();
  });
});
