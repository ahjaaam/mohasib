import { NextResponse } from "next/server";
import { createOAuthState, oauthRedirect, oauthStateCookieName } from "@/lib/email-oauth";
import { CALENDAR_CALLBACK, CALENDAR_READ_SCOPE, CALENDAR_SCOPE, CALENDAR_SETTINGS, calendarOAuthConfig, calendarOwner, calendarRedirectUri } from "@/lib/google-calendar-deadlines.server";

export async function GET(request: Request) {
  try {
    const userId = await calendarOwner();
    const { clientId, clientSecret } = calendarOAuthConfig();
    if (!clientId || !clientSecret) {
      return NextResponse.redirect(oauthRedirect(request, { calendar: "unavailable" }, CALENDAR_SETTINGS));
    }

    const state = createOAuthState("google-calendar", userId);
    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: calendarRedirectUri(request),
      response_type: "code",
      access_type: "offline",
      prompt: "consent select_account",
      scope: `openid email ${CALENDAR_SCOPE} ${CALENDAR_READ_SCOPE}`,
      state,
    }).toString();

    const response = NextResponse.redirect(authUrl);
    response.cookies.set(oauthStateCookieName("google-calendar"), state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: CALENDAR_CALLBACK,
      maxAge: 600,
    });
    return response;
  } catch {
    return NextResponse.redirect(oauthRedirect(request, { calendar: "failed" }, CALENDAR_SETTINGS));
  }
}
