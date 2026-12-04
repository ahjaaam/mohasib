import { NextRequest,NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { youCanScope,protectYouCanToken } from "@/lib/youcan.server";
import { YOUCAN_SCOPES,YouCanError } from "@/lib/youcan";
import { appOrigin } from "@/lib/email-oauth";
export async function GET(request: NextRequest) {
  try {
    const scope = await youCanScope(request.nextUrl.searchParams.get("dossierId"),true);
    if (!process.env.YOUCAN_CLIENT_ID || !process.env.YOUCAN_CLIENT_SECRET) throw new YouCanError("La connexion YouCan doit être configurée dans Mohasib.",503);
    const state = randomBytes(32).toString("hex");
    const url = new URL("https://seller-area.youcan.shop/admin/oauth/authorize");
    url.searchParams.set("client_id",process.env.YOUCAN_CLIENT_ID);
    url.searchParams.set("redirect_uri",`${appOrigin(request)}/api/integrations/youcan/callback`);
    url.searchParams.set("response_type","code"); url.searchParams.set("state",state);
    for (const scope of YOUCAN_SCOPES) url.searchParams.append("scope[]",scope);
    const response = NextResponse.redirect(url);
    response.cookies.set("mohasib_youcan_oauth",protectYouCanToken({ state,actorId:scope.actorId,dossierId:scope.dossierId,key:scope.key,at:Date.now() }),{ httpOnly:true,secure:request.nextUrl.protocol === "https:",sameSite:"lax",path:"/api/integrations/youcan",maxAge:600 });
    return response;
  } catch(error) { return Response.json({ error:error instanceof YouCanError ? error.message : "Connexion YouCan indisponible." },{ status:error instanceof YouCanError ? error.status : 503 }); }
}
