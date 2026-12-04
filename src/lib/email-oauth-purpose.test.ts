import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/account-owner", () => ({ resolveAccountOwnerId: vi.fn() }));
import { createOAuthState, oauthStateCookieName, verifyOAuthState } from "./email-oauth";
beforeEach(() => vi.stubEnv("EMAIL_TOKEN_SECRET", "local-test-signing-key"));
afterEach(() => vi.unstubAllEnvs());
describe("OAuth purpose binding", () => {
  it("keeps receive and send consent states in separate cookies", () => {
    expect(oauthStateCookieName("gmail")).not.toBe(oauthStateCookieName("gmail", "send"));
    const state = createOAuthState("gmail", "actor", "dossier", "send");
    expect(verifyOAuthState(state, state, "gmail", "actor", "send")).toMatchObject({ purpose: "send", dossierId: "dossier" });
    expect(verifyOAuthState(state, state, "gmail", "actor", "receive")).toBeNull();
  });
  it("rejects purpose tampering and mismatched cookies or actors", () => {
    const state = createOAuthState("outlook", "actor", undefined, "receive");
    const [encoded, signature] = state.split(".");
    const tampered = `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(encoded, "base64url").toString()), purpose: "send" })).toString("base64url")}.${signature}`;
    expect(verifyOAuthState(tampered, tampered, "outlook", "actor", "send")).toBeNull();
    expect(verifyOAuthState(state, "another-cookie", "outlook", "actor")).toBeNull();
    expect(verifyOAuthState(state, state, "outlook", "another-actor")).toBeNull();
  });
});
