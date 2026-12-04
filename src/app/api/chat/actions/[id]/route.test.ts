import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ act: vi.fn(), rate: vi.fn() }));
vi.mock("@/lib/chat-workflows.server", () => ({ actOnWorkflow: mocks.act, WorkflowError: class extends Error { constructor(message: string, public status = 400) { super(message); } } }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mocks.rate, getClientIp: () => "127.0.0.1", tooManyRequests: () => new Response("Rate limited", { status: 429 }) }));
import { POST } from "./route";
import { WorkflowError } from "@/lib/chat-workflows.server";
const params = { params: Promise.resolve({ id: "action" }) };
function request(body: unknown, origin?: string) { return new NextRequest("https://app.mohasibai.com/api/chat/actions/action", { method: "POST", headers: { "Content-Type": "application/json", ...(origin ? { origin } : {}) }, body: JSON.stringify(body) }); }
beforeEach(() => { vi.clearAllMocks(); mocks.rate.mockResolvedValue({ allowed: true }); mocks.act.mockResolvedValue({ id: "action", status: "completed" }); });
describe("chat action route", () => {
  it("executes an explicit operation and prevents caching financial previews", async () => {
    const response = await POST(request({ operation: "confirm" }), params);
    expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.act).toHaveBeenCalledWith("action", "confirm", {}, expect.any(Request));
  });
  it("rejects cross-origin submissions before execution", async () => {
    expect((await POST(request({ operation: "confirm" }, "https://elsewhere.example"), params)).status).toBe(403);
    expect(mocks.act).not.toHaveBeenCalled();
  });
  it.each([null, {}, { operation: "send_immediately" }])("rejects malformed or unsupported operations", async (body) => {
    expect((await POST(request(body), params)).status).toBe(400); expect(mocks.act).not.toHaveBeenCalled();
  });
  it("preserves authorization failures without exposing internal exceptions", async () => {
    mocks.act.mockRejectedValue(new WorkflowError("Accès refusé", 403));
    const forbidden = await POST(request({ operation: "confirm" }), params);
    expect(forbidden.status).toBe(403); expect(await forbidden.json()).toEqual({ error: "Accès refusé" });
    mocks.act.mockRejectedValue(new Error("secret database detail"));
    const failure = await POST(request({ operation: "confirm" }), params);
    expect(failure.status).toBe(503); expect(JSON.stringify(await failure.json())).not.toContain("secret");
  });
  it("rate limits repeated action requests", async () => {
    mocks.rate.mockResolvedValue({ allowed: false });
    expect((await POST(request({ operation: "confirm" }), params)).status).toBe(429); expect(mocks.act).not.toHaveBeenCalled();
  });
});
