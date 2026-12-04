import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/email-oauth", () => ({ decodeTokenPayload: JSON.parse }));
import { usableEmailToken } from "./email-access-token";
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal("fetch", mocks.fetch);
  vi.stubEnv("MICROSOFT_CLIENT_ID", "test-id"); vi.stubEnv("MICROSOFT_CLIENT_SECRET", "test-secret");
  vi.stubEnv("GOOGLE_CLIENT_ID", "test-id"); vi.stubEnv("GOOGLE_CLIENT_SECRET", "test-secret");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("shared email token refresh", () => {
  it("preserves granted send permissions and rotating refresh tokens", async () => {
    mocks.fetch.mockResolvedValue(Response.json({ access_token: "new-access", refresh_token: "new-refresh", expires_in: 3600 }));
    const token = await usableEmailToken("outlook", JSON.stringify({ access_token: "expired", refresh_token: "old-refresh", scope: "Mail.Read Mail.Send", expires_at: 1 }));
    expect(token).toMatchObject({ access_token: "new-access", refresh_token: "new-refresh", scope: "Mail.Read Mail.Send" });
    expect(mocks.fetch.mock.calls[0][1].body.has("scope")).toBe(false);
  });
  it("checks the provider's refreshed scopes rather than assuming send remains granted", async () => {
    mocks.fetch.mockResolvedValue(Response.json({ access_token: "new-access", scope: "Mail.Read" }));
    const token = await usableEmailToken("outlook", JSON.stringify({ refresh_token: "refresh", scope: "Mail.Send" }));
    expect(token.scope).toBe("Mail.Read");
  });
  it("does not refresh an unexpired access token unnecessarily", async () => {
    const token = { access_token: "access", scope: "https://www.googleapis.com/auth/gmail.send", expires_at: Date.now() + 3600000 };
    expect(await usableEmailToken("gmail", JSON.stringify(token))).toEqual(token);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("requires reconnection when an expired token cannot be refreshed", async () => {
    await expect(usableEmailToken("gmail", JSON.stringify({ access_token: "expired", expires_at: 1 }))).rejects.toThrow("renouvelée");
  });
});
