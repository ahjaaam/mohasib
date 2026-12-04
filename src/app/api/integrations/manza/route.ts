import {NextRequest} from "next/server";
import {manzaScope,manzaStatus,connectManza,disconnectManza,activeManza,setupManzaWebhook} from "@/lib/manza.server";
import {ManzaError} from "@/lib/manza";
import {appOrigin} from "@/lib/email-oauth";
import {checkRateLimit,getClientIp,tooManyRequests} from "@/lib/rate-limit";
export const maxDuration=120;
const failure=(error:unknown)=>Response.json({error:error instanceof ManzaError?error.message:"Manza est momentanément indisponible."},{status:error instanceof ManzaError?error.status:503});
export async function GET(request:NextRequest){try{return Response.json(await manzaStatus(await manzaScope(request.nextUrl.searchParams.get("dossierId"))),{headers:{"Cache-Control":"no-store"}});}catch(error){return failure(error);}}
export async function POST(request:NextRequest){
 if(request.headers.get("origin")&&request.headers.get("origin")!==request.nextUrl.origin)return new Response("Forbidden",{status:403});
 const rate=await checkRateLimit(getClientIp(request),"manza/manage",{maxAttempts:15,windowMs:60000,blockMs:60000});if(!rate.allowed)return tooManyRequests(rate,15,"Trop de demandes Manza.");
 try{const body=await request.json(),scope=await manzaScope(typeof body.dossierId==="string"?body.dossierId:null,true);
  if(body.operation==="connect")return Response.json(await connectManza(scope,body,appOrigin(request)));
  if(body.operation==="disconnect"){await disconnectManza(scope);return Response.json({ok:true});}
  if(body.operation==="webhook"){const row=await activeManza(scope);if(!row)throw new ManzaError("Connectez votre compte Manza.",409);await setupManzaWebhook(row.id,appOrigin(request));return Response.json({ok:true});}
  throw new ManzaError("Action inconnue.");
 }catch(error){return failure(error);}
}
