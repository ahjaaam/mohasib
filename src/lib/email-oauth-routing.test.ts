import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ purpose: "receive" as "receive" | "send", updates: [] as Array<{ table: string; patch: Record<string, unknown> }>, verify: vi.fn(), fetch: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: (table: string) => {
  const builder = { update: (patch: Record<string, unknown>) => { mocks.updates.push({ table, patch }); return builder; }, eq: () => builder, then: (resolve: (value: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve) };
  return builder;
} }) }));
vi.mock("@/lib/email-oauth", () => ({
  dossierSettingsPath: (id: string) => `/dossier/${id}`, encodeTokenPayload: JSON.stringify,
  getCurrentCompanyId: async () => ({ user: { id: "actor" }, companyId: "company" }), getCurrentUserForDossier: async () => ({ id: "actor" }),
  getOAuthConfig: () => ({ clientId: "client", clientSecret: "secret", redirectUri: "https://app.example/callback" }),
  oauthRedirect: (_request: Request, params: Record<string, string>) => new URL(`https://app.example/settings?${new URLSearchParams(params)}`),
  oauthStateCookieName: (provider: string, purpose: string) => `state_${provider}_${purpose}`,
  peekOAuthStateDossierId: () => undefined, peekOAuthStatePurpose: () => mocks.purpose, verifyOAuthState: mocks.verify,
}));
import { GET as gmailCallback } from "../app/api/oauth/gmail/callback/route";
import { GET as outlookCallback } from "../app/api/oauth/outlook/callback/route";
import { POST as gmailDisconnect } from "../app/api/oauth/gmail/disconnect/route";
import { POST as outlookDisconnect } from "../app/api/oauth/outlook/disconnect/route";
beforeEach(() => {
  vi.clearAllMocks(); mocks.updates = []; mocks.purpose = "receive";
  mocks.verify.mockImplementation(() => ({ purpose: mocks.purpose }));
  mocks.fetch.mockImplementation(async (url: string) => Response.json(url.includes("token") ? { access_token: "access", scope: "scope", expires_in: 3600 } : { email: "chosen@atlas.ma", mail: "chosen@atlas.ma" }));
  vi.stubGlobal("fetch", mocks.fetch);
});
import { afterEach } from "vitest";
afterEach(() => vi.unstubAllGlobals());
const providers = [["gmail", gmailCallback, gmailDisconnect], ["outlook", outlookCallback, outlookDisconnect]] as const;
describe("independent mailbox persistence", () => {
  it.each(providers)("stores %s sending consent only in the dedicated outgoing fields", async (provider, callback) => {
    mocks.purpose = "send";
    const response = await callback(new Request("https://app.example/callback?code=code&state=state", { headers: { cookie: `state_${provider}_send=signed-send; state_${provider}_receive=signed-receive` } }));
    expect(response.status).toBe(307);
    expect(Object.keys(mocks.updates[0].patch).sort()).toEqual([`${provider}_send_connected_at`, `${provider}_send_email`, `${provider}_send_token_encrypted`]);
    expect(mocks.verify).toHaveBeenCalledWith("state", "signed-send", provider, "actor", "send");
  });
  it.each(providers)("ignores caller-supplied purpose when persisting %s receiving consent", async (provider, callback) => {
    await callback(new Request("https://app.example/callback?code=code&state=state&purpose=send"));
    expect(mocks.updates[0].patch).toHaveProperty(`${provider}_email`, "chosen@atlas.ma");
    expect(mocks.updates[0].patch).not.toHaveProperty(`${provider}_send_email`);
  });
  it.each(providers)("disconnects %s outgoing credentials without clearing receiving credentials", async (provider, _callback, disconnect) => {
    await disconnect(new NextRequest("https://app.example/disconnect", { method: "POST", body: JSON.stringify({ purpose: "send" }) }));
    expect(mocks.updates[0].patch).toEqual({ [`${provider}_send_token_encrypted`]: null, [`${provider}_send_email`]: null, [`${provider}_send_connected_at`]: null });
  });
  it.each(providers)("disconnects %s receiving credentials without clearing sending credentials", async (provider, _callback, disconnect) => {
    await disconnect(new NextRequest("https://app.example/disconnect", { method: "POST", body: "{}" }));
    expect(mocks.updates[0].patch).toHaveProperty(`${provider}_token_encrypted`, null);
    expect(Object.keys(mocks.updates[0].patch).some((key) => key.includes("_send_"))).toBe(false);
  });
});
