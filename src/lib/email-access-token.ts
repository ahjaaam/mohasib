import "server-only";
import { decodeTokenPayload, type EmailProvider } from "@/lib/email-oauth";

export type OAuthToken = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  expires_at?: number;
  stored_at?: number;
  token_type?: string;
  scope?: string;
};

function tokenExpired(token: OAuthToken) {
  const expiresAt = token.expires_at
    ?? (token.stored_at && token.expires_in ? token.stored_at + token.expires_in * 1000 : 0);
  if (!expiresAt && token.refresh_token) return true;
  return !token.access_token || (expiresAt > 0 && Date.now() >= expiresAt - 60_000);
}

async function refreshToken(provider: EmailProvider, token: OAuthToken) {
  if (!token.refresh_token) throw new Error(`La connexion ${provider} doit être renouvelée.`);

  const isGmail = provider === "gmail";
  const clientId = isGmail
    ? process.env.GOOGLE_CLIENT_ID || process.env.GMAIL_CLIENT_ID
    : process.env.MICROSOFT_CLIENT_ID || process.env.OUTLOOK_CLIENT_ID;
  const clientSecret = isGmail
    ? process.env.GOOGLE_CLIENT_SECRET || process.env.GMAIL_CLIENT_SECRET
    : process.env.MICROSOFT_CLIENT_SECRET || process.env.OUTLOOK_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error(`Configuration ${provider} incomplète.`);

  const response = await fetch(
    isGmail
      ? "https://oauth2.googleapis.com/token"
      : "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: token.refresh_token,
        grant_type: "refresh_token",
        // Omitting scope preserves the originally granted permissions, including Mail.Send.
      }),
    },
  );
  if (!response.ok) throw new Error(`Impossible de renouveler la connexion ${provider}.`);

  const refreshed = await response.json() as OAuthToken;
  return {
    ...token,
    ...refreshed,
    refresh_token: refreshed.refresh_token || token.refresh_token,
    scope: refreshed.scope || token.scope,
    stored_at: Date.now(),
    expires_at: Date.now() + Number(refreshed.expires_in ?? 3600) * 1000,
  };
}

export async function usableEmailToken(provider: EmailProvider, encoded: string) {
  let token = decodeTokenPayload<OAuthToken>(encoded);
  if (tokenExpired(token)) token = await refreshToken(provider, token);
  if (!token.access_token) throw new Error(`Jeton ${provider} invalide.`);
  return token;
}

