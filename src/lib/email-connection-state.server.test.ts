import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ scopes: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/email-oauth", () => ({ decodeTokenPayload: JSON.parse }));
vi.mock("@/lib/business-email.server", () => ({ hasEmailSendScope: mocks.scopes }));
import { emailConnectionState } from "./email-connection-state.server";
beforeEach(() => mocks.scopes.mockImplementation((_provider, scope) => scope === "sending-allowed"));
describe("settings mailbox metadata", () => {
  it("exposes connection and granted sending state without serializing encrypted tokens", () => {
    const state = emailConnectionState({ raison_sociale: "Atlas", gmail_email: "compta@atlas.ma", gmail_send_token_encrypted: '{"scope":"sending-allowed","access_token":"private-secret"}', outlook_send_token_encrypted: '{"scope":"read-only","access_token":"other-secret"}' });
    expect(state).toMatchObject({ raison_sociale: "Atlas", gmail_email: "compta@atlas.ma", gmail_send_connected: true, gmail_send_enabled: true, outlook_send_connected: true, outlook_send_enabled: false });
    expect(JSON.stringify(state)).not.toContain("secret"); expect(state).not.toHaveProperty("gmail_send_token_encrypted"); expect(state).not.toHaveProperty("outlook_send_token_encrypted");
    expect(mocks.scopes).toHaveBeenCalledWith("gmail", "sending-allowed");
  });
  it("keeps existing document-import accounts separate and strips all credential fields", () => {
    const state = emailConnectionState({ gmail_email: "documents@atlas.ma", gmail_token_encrypted: '{"scope":"sending-allowed","access_token":"receiver"}', gmail_send_email: "commercial@atlas.ma", gmail_send_token_encrypted: '{"scope":"sending-allowed","access_token":"sender"}' });
    expect(state).toMatchObject({ gmail_connected: true, gmail_send_connected: true, gmail_send_enabled: true, gmail_email: "documents@atlas.ma", gmail_send_email: "commercial@atlas.ma" });
    expect(state).not.toHaveProperty("gmail_token_encrypted"); expect(state).not.toHaveProperty("gmail_send_token_encrypted");
    const receivingOnly = emailConnectionState({ gmail_token_encrypted: '{"scope":"sending-allowed","access_token":"receiver"}' });
    expect(receivingOnly).toMatchObject({ gmail_connected: true, gmail_send_connected: false, gmail_send_enabled: false });
  });
  it("marks missing or undecodable credentials as unable to send", () => {
    expect(emailConnectionState({ gmail_send_token_encrypted: JSON.stringify({ scope: "sending-allowed" }) }).gmail_send_enabled).toBe(false);
    expect(emailConnectionState({ gmail_send_token_encrypted: "invalid" })).toMatchObject({ gmail_send_connected: true, gmail_send_enabled: false, outlook_connected: false, outlook_send_enabled: false });
  });
});
