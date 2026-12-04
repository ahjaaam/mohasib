import "server-only";
import { decodeTokenPayload } from "@/lib/email-oauth";
import { hasEmailSendScope } from "@/lib/business-email.server";

// Only safe connection metadata is passed to client settings components.
export function emailConnectionState(record: Record<string, unknown>) {
  function state(provider: "gmail" | "outlook") {
    const encoded = record[`${provider}_send_token_encrypted`];
    let sendEnabled = false;
    if (typeof encoded === "string" && encoded) {
      try {
        const token = decodeTokenPayload<{ scope?: string; access_token?: string; refresh_token?: string }>(encoded);
        sendEnabled = !!(token.access_token || token.refresh_token) && hasEmailSendScope(provider, token.scope);
      } catch { /* Invalid credentials require reconnection. */ }
    }
    return { connected: !!encoded, sendEnabled };
  }
  const gmail = state("gmail"), outlook = state("outlook");
  const safeRecord = { ...record };
  for (const field of ["gmail_token_encrypted", "outlook_token_encrypted", "gmail_send_token_encrypted", "outlook_send_token_encrypted"]) delete safeRecord[field];
  return { ...safeRecord, gmail_connected: !!record.gmail_token_encrypted, outlook_connected: !!record.outlook_token_encrypted,
    gmail_send_connected: gmail.connected, gmail_send_enabled: gmail.sendEnabled, outlook_send_connected: outlook.connected, outlook_send_enabled: outlook.sendEnabled };
}
