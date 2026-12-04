import { NextRequest } from "next/server";
import { activeYouCan, disconnectYouCan, readYouCan, syncYouCan, youCanScope, youCanStatus } from "@/lib/youcan.server";
import { YouCanError } from "@/lib/youcan";
import { appOrigin } from "@/lib/email-oauth";
import { checkRateLimit,getClientIp,tooManyRequests } from "@/lib/rate-limit";
export const maxDuration = 120;
function errorResponse(error: unknown) { return Response.json({ error:error instanceof YouCanError ? error.message : "L’intégration YouCan est momentanément indisponible." },{ status:error instanceof YouCanError ? error.status : 503 }); }
export async function GET(request: NextRequest) {
  try {
    const scope = await youCanScope(request.nextUrl.searchParams.get("dossierId"));
    const action = request.nextUrl.searchParams.get("action");
    if (action === "orders") return Response.json(await readYouCan(scope,{ period:"all",query:request.nextUrl.searchParams.get("q") ?? "",offset:request.nextUrl.searchParams.get("offset") ?? 0 },false),{ headers:{ "Cache-Control":"no-store" } });
    return Response.json(await youCanStatus(scope),{ headers:{ "Cache-Control":"no-store" } });
  } catch(error) { return errorResponse(error); }
}
export async function POST(request: NextRequest) {
  if (request.headers.get("origin") && request.headers.get("origin") !== request.nextUrl.origin) return Response.json({ error:"Origine non autorisée." },{ status:403 });
  const rate = await checkRateLimit(getClientIp(request),"youcan/manage",{ maxAttempts:30,windowMs:60000,blockMs:60000 });
  if (!rate.allowed) return tooManyRequests(rate,30,"Trop de demandes de synchronisation.");
  try {
    const body = await request.json();
    const scope = await youCanScope(typeof body.dossierId === "string" ? body.dossierId : null,true);
    if (body.operation === "disconnect") { await disconnectYouCan(scope); return Response.json({ ok:true }); }
    if (body.operation !== "sync") throw new YouCanError("Action inconnue.");
    const row = await activeYouCan(scope);
    if (!row) throw new YouCanError("Connectez votre boutique YouCan.",409);
    return Response.json(await syncYouCan(row.id,appOrigin(request)));
  } catch(error) { return errorResponse(error); }
}
