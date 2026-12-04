import { NextResponse } from "next/server";
import { createOAuthState, oauthRedirect, oauthStateCookieName } from "@/lib/email-oauth";
import {
  BUSINESS_CALLBACK, BUSINESS_SCOPE, businessOwner, businessRedirectUri, businessStatus,
} from "@/lib/google-business.server";

export async function GET(request: Request) {
  try {
    const { userId, companyId } = await businessOwner();
    const status = await businessStatus(companyId);
    const clientId = process.env.GOOGLE_BUSINESS_CLIENT_ID;
    if (!status.configured || !clientId) {
      return NextResponse.redirect(oauthRedirect(request, { googleBusiness: "unavailable" }));
    }
    if (status.connectionId) {
      return NextResponse.redirect(oauthRedirect(request, { googleBusiness: "already-connected" }));
    }

    const state = createOAuthState("google-business", userId, companyId);
    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: businessRedirectUri(request),
      response_type: "code",
      access_type: "offline",
      prompt: "consent select_account",
      scope: BUSINESS_SCOPE,
      state,
    }).toString();
    const response = NextResponse.redirect(authUrl);
    response.cookies.set(oauthStateCookieName("google-business"), state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: BUSINESS_CALLBACK,
      maxAge: 600,
    });
    return response;
  } catch {
    return NextResponse.redirect(oauthRedirect(request, { googleBusiness: "failed" }));
  }
}
