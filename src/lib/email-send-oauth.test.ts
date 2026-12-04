import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: "actor" } } }) } }) }));
vi.mock("@/lib/email-oauth", () => ({
  createOAuthState: () => "signed-state", dossierSettingsPath: (id: string) => `/dossier/${id}`,
  getCurrentUserForDossier: async () => ({ id: "actor" }),
  getOAuthConfig: (provider: string) => ({ clientId: "client", clientSecret: "secret", redirectUri: `https://app.example/api/oauth/${provider}/callback` }),
  oauthRedirect: (_request: Request, _params: unknown, path = "/settings") => new URL(path, "https://app.example"),
  oauthStateCookieName: (provider: string) => `mohasib_oauth_state_${provider}`,
}));
import { GET as gmail } from "../app/api/oauth/gmail/connect/route";
import { GET as outlook } from "../app/api/oauth/outlook/connect/route";

describe("opt-in mailbox sending consent", () => {
  it.each([["gmail", gmail, "https://www.googleapis.com/auth/gmail.send"], ["outlook", outlook, "Mail.Send"]] as const)("requests %s sending permission only when the owner chooses to authorize sending", async (_provider, connect, sendScope) => {
    const readOnly = await connect(new Request("https://app.example/api/connect"));
    const sending = await connect(new Request("https://app.example/api/connect?purpose=send"));
    const defaultScopes = new URL(readOnly.headers.get("location")!).searchParams.get("scope")!.split(" ");
    const sendScopes = new URL(sending.headers.get("location")!).searchParams.get("scope")!.split(" ");
    expect(defaultScopes).not.toContain(sendScope);
    expect(sendScopes).toContain(sendScope);
    expect(new URL(sending.headers.get("location")!).searchParams.get("prompt")).toContain("select_account");
    expect(sendScopes).not.toContain(_provider === "gmail" ? "https://www.googleapis.com/auth/gmail.readonly" : "Mail.Read");
    expect(sending.headers.get("set-cookie")).toContain("signed-state");
  });
});
