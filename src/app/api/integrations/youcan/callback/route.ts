import { NextRequest,NextResponse } from "next/server";
import { decodeTokenPayload,appOrigin } from "@/lib/email-oauth";
import { connectYouCan,youCanScope } from "@/lib/youcan.server";
import { youCanTokens } from "@/lib/youcan-api.server";
import { integrationsPath, WORKSPACE_INTEGRATIONS_PATH } from "@/lib/workspace-integrations";
export async function GET(request: NextRequest) {
  let path = WORKSPACE_INTEGRATIONS_PATH;
  let success = false;
  try {
    const cookie = request.cookies.get("mohasib_youcan_oauth")?.value;
    if (!cookie?.startsWith("aes256gcm:")) throw new Error("Missing state");
    const state = decodeTokenPayload<{ state:string;actorId:string;dossierId:string|null;key:string;at:number }>(cookie);
    if (!state.state || state.state !== request.nextUrl.searchParams.get("state") || !Number.isFinite(state.at) || Date.now()-state.at>600000 || state.at>Date.now()) throw new Error("Invalid state");
    const scope = await youCanScope(state.dossierId,true);
    if (scope.actorId !== state.actorId || scope.key !== state.key) throw new Error("Account changed");
    path = integrationsPath(scope.dossierId);
    const code = request.nextUrl.searchParams.get("code");
    if (!code || request.nextUrl.searchParams.has("error")) throw new Error("Authorization denied");
    const tokens = await youCanTokens({ grant_type:"authorization_code",code,redirect_uri:`${appOrigin(request)}/api/integrations/youcan/callback` });
    await connectYouCan(scope,tokens);
    success = true;
  } catch { /* Never put authorization codes, provider messages or tokens in redirects. */ }
  const url = new URL(path,appOrigin(request));
  url.searchParams.set(success ? "success" : "error",success ? "youcan" : "youcan_failed");
  const response = NextResponse.redirect(url);
  response.cookies.delete({ name:"mohasib_youcan_oauth",path:"/api/integrations/youcan" });
  return response;
}
