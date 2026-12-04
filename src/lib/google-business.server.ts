import "server-only";

import { randomUUID } from "node:crypto";
import { appOrigin, decodeTokenPayload, encodeTokenPayload } from "./email-oauth";
import type { GoogleBusinessStatus } from "./google-business";
import { settingsTabAllowedOnPlan } from "./settings-navigation";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";
import { getUserAccessProfile, resolveTeamContext } from "./team";

export const BUSINESS_CALLBACK = "/api/oauth/google-business/callback";
export const BUSINESS_SCOPE = "https://www.googleapis.com/auth/business.manage";
const TABLE = "google_business_connections";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

type Token = { access_token: string; refresh_token?: string; scope?: string };

export class GoogleBusinessError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function businessOAuthConfig() {
  return {
    clientId: process.env.GOOGLE_BUSINESS_CLIENT_ID,
    clientSecret: process.env.GOOGLE_BUSINESS_CLIENT_SECRET,
  };
}

export function businessRedirectUri(request: Request) {
  return new URL(BUSINESS_CALLBACK, appOrigin(request)).href;
}

export async function businessOwner(allowDisconnect = false) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new GoogleBusinessError(401, "Connectez-vous à Mohasib.");
  const [access, context] = await Promise.all([getUserAccessProfile(user.id), resolveTeamContext(user.id)]);
  if (!access.isOwner || context?.ownerId !== user.id
    || context.track !== "business" || (!allowDisconnect && !settingsTabAllowedOnPlan("integrations", context.plan))) {
    throw new GoogleBusinessError(403, "Votre compte n’a pas accès à cette intégration.");
  }
  return { userId: user.id, companyId: context.companyId };
}

export async function businessStatus(companyId: string): Promise<GoogleBusinessStatus> {
  const { clientId, clientSecret } = businessOAuthConfig();
  const { data, error } = await createAdminClient().from(TABLE).select("connection_id")
    .eq("company_id", companyId).maybeSingle();
  if (error) throw error;
  return { configured: !!(clientId && clientSecret), connectionId: data?.connection_id ?? null };
}

async function googleToken(params: Record<string, string>): Promise<Token> {
  const { clientId, clientSecret } = businessOAuthConfig();
  if (!clientId || !clientSecret) {
    throw new GoogleBusinessError(503, "Google Business Profile est indisponible sur ce serveur.");
  }
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ ...params, client_id: clientId, client_secret: clientSecret }),
  });
  const token = await response.json().catch(() => null);
  if (token?.error === "invalid_grant") {
    throw new GoogleBusinessError(401, "L’autorisation Google a expiré. Reconnectez votre compte Google.");
  }
  if (!response.ok || typeof token?.access_token !== "string") {
    throw new GoogleBusinessError(502, "Impossible d’obtenir l’autorisation Google.");
  }
  return token;
}

export async function connectBusiness(companyId: string, code: string, redirectUri: string) {
  const token = await googleToken({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
  if (!token.refresh_token || !token.scope?.split(/\s+/).includes(BUSINESS_SCOPE)) {
    throw new GoogleBusinessError(403, "Autorisez la gestion de vos fiches d’établissement.");
  }
  const { error } = await createAdminClient().from(TABLE).insert({
    company_id: companyId,
    connection_id: randomUUID(),
    refresh_token_encrypted: encodeTokenPayload({ refresh_token: token.refresh_token }),
  });
  if (error?.code === "23505") throw new GoogleBusinessError(409, "Déconnectez d’abord le compte Google actuel.");
  if (error) throw error;
}

async function readConnection(companyId: string, connectionId: string) {
  const { data, error } = await createAdminClient().from(TABLE).select("refresh_token_encrypted")
    .eq("company_id", companyId).eq("connection_id", connectionId).maybeSingle();
  if (error) throw error;
  if (!data) throw new GoogleBusinessError(409, "La connexion Google a changé. Actualisez les paramètres.");
  return data.refresh_token_encrypted as string;
}

export async function disconnectBusiness(companyId: string, connectionId: string) {
  const encrypted = await readConnection(companyId, connectionId);
  const { refresh_token } = decodeTokenPayload<{ refresh_token: string }>(encrypted);
  // This integration uses a dedicated Google Cloud project so revoking consent leaves other integrations intact.
  let revoked = false;
  try {
    const response = await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      body: new URLSearchParams({ token: refresh_token }),
      signal: AbortSignal.timeout(10_000),
    });
    const error = response.ok ? null : await response.json().catch(() => null);
    revoked = response.ok || error?.error === "invalid_token";
  } catch {
    // Disable access locally even if Google cannot be reached.
  }

  const { error } = await createAdminClient().from(TABLE).delete()
    .eq("company_id", companyId).eq("connection_id", connectionId);
  if (error) throw error;
  return { revoked };
}

export async function businessApi(companyId: string, connectionId: string) {
  const encrypted = await readConnection(companyId, connectionId);
  const { refresh_token } = decodeTokenPayload<{ refresh_token: string }>(encrypted);
  const token = await googleToken({ grant_type: "refresh_token", refresh_token });
  if (token.refresh_token && token.refresh_token !== refresh_token) {
    const { error } = await createAdminClient().from(TABLE)
      .update({ refresh_token_encrypted: encodeTokenPayload({ refresh_token: token.refresh_token }) })
      .eq("company_id", companyId).eq("connection_id", connectionId).eq("refresh_token_encrypted", encrypted);
    if (error) throw error;
  }

  return async function google<T>(url: URL, method = "GET", body?: unknown): Promise<T> {
    const response = await fetch(url, {
      method,
      cache: "no-store",
      headers: { Authorization: `Bearer ${token.access_token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const messages: Record<number, string> = {
        400: "Google a refusé la demande. Vérifiez les informations saisies et le statut de la fiche.",
        401: "L’autorisation Google a expiré. Reconnectez votre compte Google.",
        403: "Google a refusé l’accès. Vérifiez vos autorisations et la validation de la fiche.",
        404: "Google n’a pas trouvé cette fiche ou cet avis.",
        429: "Le quota Google est indisponible ou atteint. Réessayez plus tard.",
      };
      throw new GoogleBusinessError(messages[response.status] ? response.status : 502,
        messages[response.status] ?? "Google Business Profile est temporairement indisponible.");
    }
    if (method === "DELETE" || response.status === 204) return undefined as T;
    return response.json();
  };
}
