import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ insert: vi.fn(), rate: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert: mocks.insert }) }) }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mocks.rate, getClientIp: () => "127.0.0.1", tooManyRequests: () => new Response("Rate limited", { status: 429 }) }));
import { POST } from "./route";

const valid = { firstName: "Amal", lastName: "Test", email: "AMAL@example.com", company: "Atlas", jobTitle: "Direction", countryCode: "+212", phone: "612345678", need: "Découvrir Mohasib", message: "Gestion des factures" };
const request = (body: unknown) => new NextRequest("http://localhost/api/demo-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => { vi.clearAllMocks(); mocks.rate.mockResolvedValue({ allowed: true }); mocks.insert.mockResolvedValue({ error: null }); });

describe("demo requests", () => {
  it("saves a qualified request in the existing demo queue", async () => {
    expect((await POST(request(valid))).status).toBe(200);
    expect(mocks.insert).toHaveBeenCalledWith({ nom: "Amal Test", email: "amal@example.com", telephone: "+212 612345678", entreprise: "Atlas", besoin: "Découvrir Mohasib\n\nFonction : Direction\n\nGestion des factures" });
  });
  it("rejects invalid fields before saving", async () => {
    expect((await POST(request({ ...valid, email: "invalid", firstName: " " }))).status).toBe(422);
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("ignores honeypot submissions", async () => {
    expect((await POST(request({ ...valid, website: "spam" }))).status).toBe(200);
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("rate limits repeated submissions", async () => {
    mocks.rate.mockResolvedValue({ allowed: false });
    expect((await POST(request(valid))).status).toBe(429);
    expect(mocks.insert).not.toHaveBeenCalled();
  });
  it("reports save failures without exposing database details", async () => {
    mocks.insert.mockResolvedValue({ error: { code: "TEST", message: "private detail" } });
    const response = await POST(request(valid));
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("private detail");
  });
});
