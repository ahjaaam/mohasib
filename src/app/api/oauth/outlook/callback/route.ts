import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  dossierSettingsPath, encodeTokenPayload, getCurrentCompanyId, getCurrentUserForDossier,
  getOAuthConfig, oauthRedirect, oauthStateCookieName, peekOAuthStateDossierId, peekOAuthStatePurpose, verifyOAuthState,
} from "@/lib/email-oauth";

function redirectAndClearState(request: Request, params: Record<string, string>, path?: string) {
  const response = NextResponse.redirect(oauthRedirect(request, params, path));
  response.cookies.set(oauthStateCookieName("outlook", peekOAuthStatePurpose(new URL(request.url).searchParams.get("state"))), "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/oauth/outlook/callback",
    maxAge: 0,
  });
  return response;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const stateToken = url.searchParams.get("state");
  const purpose = peekOAuthStatePurpose(stateToken);
  const peekedDossierId = peekOAuthStateDossierId(stateToken);
  const redirectPath = peekedDossierId ? dossierSettingsPath(peekedDossierId) : undefined;
  if (!code) return redirectAndClearState(request, { error: "outlook_failed" }, redirectPath);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return redirectAndClearState(request, { error: "outlook_failed" }, redirectPath);

  const statePayload = verifyOAuthState(
    stateToken,
    request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${oauthStateCookieName("outlook", purpose)}=`))?.split("=").slice(1).join("="),
    "outlook",
    user.id,
    purpose,
  );
  if (!statePayload) return redirectAndClearState(request, { error: "outlook_invalid_state" }, redirectPath);

  const dossierId = statePayload.dossierId;
  let companyId: string | null = null;
  if (dossierId) {
    const authorizedUser = await getCurrentUserForDossier(dossierId);
    if (!authorizedUser) return redirectAndClearState(request, { error: "outlook_failed" }, redirectPath);
  } else {
    const result = await getCurrentCompanyId();
    if (!result.companyId) return redirectAndClearState(request, { error: "outlook_failed" }, redirectPath);
    companyId = result.companyId;
  }

  const config = getOAuthConfig("outlook", request);
  if (!config.clientId || !config.clientSecret) {
    return redirectAndClearState(request, { error: "outlook_not_configured" }, redirectPath);
  }

  const tokenRes = await fetch("https://login.microsoftonline.com/common/oauth2/v2.0/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!tokenRes.ok) return redirectAndClearState(request, { error: "outlook_failed" }, redirectPath);

  const tokenPayload = await tokenRes.json();
  tokenPayload.stored_at = Date.now();
  tokenPayload.expires_at = Date.now() + Number(tokenPayload.expires_in ?? 3600) * 1000;
  const profileRes = await fetch("https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName", {
    headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
  });
  const profile = profileRes.ok ? await profileRes.json() : null;
  const email = profile?.mail || profile?.userPrincipalName || null;
  if (!profileRes.ok || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? "")) return redirectAndClearState(request, { error: "outlook_failed" }, redirectPath);

  const admin = createAdminClient();
  const prefix = statePayload.purpose === "send" ? "outlook_send" : "outlook";
  const update = {
    [`${prefix}_token_encrypted`]: encodeTokenPayload(tokenPayload),
    [`${prefix}_email`]: email,
    [`${prefix}_connected_at`]: new Date().toISOString(),
  };
  const { error } = dossierId
    ? await admin.from("dossiers").update(update).eq("id", dossierId)
    : await admin.from("companies").update(update).eq("id", companyId);

  if (error) return redirectAndClearState(request, { error: "outlook_failed" }, redirectPath);
  return redirectAndClearState(request, { success: statePayload.purpose === "send" ? "outlook_send" : "outlook" }, redirectPath);
}
