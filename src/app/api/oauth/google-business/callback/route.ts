import { NextRequest, NextResponse } from "next/server";
import { oauthRedirect, oauthStateCookieName, verifyOAuthState } from "@/lib/email-oauth";
import { BUSINESS_CALLBACK, businessOwner, businessRedirectUri, connectBusiness } from "@/lib/google-business.server";

export async function GET(request: NextRequest) {
  const cookie = oauthStateCookieName("google-business");
  const code = request.nextUrl.searchParams.get("code");
  let result = "failed";

  try {
    if (code && !request.nextUrl.searchParams.has("error")) {
      const { userId, companyId } = await businessOwner();
      const state = verifyOAuthState(
        request.nextUrl.searchParams.get("state"), request.cookies.get(cookie)?.value, "google-business", userId,
      );
      if (state?.dossierId === companyId) {
        await connectBusiness(companyId, code, businessRedirectUri(request));
        result = "connected";
      }
    }
  } catch {
    // Keep Google and database error details out of the redirect.
  }

  const response = NextResponse.redirect(oauthRedirect(request, { googleBusiness: result }));
  response.cookies.set(cookie, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: BUSINESS_CALLBACK,
    maxAge: 0,
  });
  return response;
}
