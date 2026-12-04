import { NextRequest, NextResponse } from "next/server";
import { oauthRedirect, oauthStateCookieName, verifyOAuthState } from "@/lib/email-oauth";
import { CALENDAR_CALLBACK, CALENDAR_SETTINGS, calendarOwner, calendarRedirectUri, connectCalendar, syncCalendar } from "@/lib/google-calendar-deadlines.server";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const cookie = oauthStateCookieName("google-calendar");
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  let result = "failed";
  try {
    if (code) {
      const userId = await calendarOwner();
      if (verifyOAuthState(state, request.cookies.get(cookie)?.value, "google-calendar", userId)) {
        await connectCalendar(userId, code, calendarRedirectUri(request));
        result = "connected";
        try { await syncCalendar(userId); } catch { result = "sync-pending"; }
      }
    }
  } catch {
    // Provider and database errors must never include credentials in a redirect.
  }
  const response = NextResponse.redirect(oauthRedirect(request, { calendar: result }, CALENDAR_SETTINGS));
  response.cookies.set(cookie, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: CALENDAR_CALLBACK,
    maxAge: 0,
  });
  return response;
}
