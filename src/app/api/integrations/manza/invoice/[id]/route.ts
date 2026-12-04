import {NextRequest} from "next/server";
import {manzaScope,getManzaInvoice,createManzaInvoiceLink,actOnManzaInvoice} from "@/lib/manza.server";
import {ManzaError} from "@/lib/manza";
import {checkRateLimit,getClientIp,tooManyRequests} from "@/lib/rate-limit";
export const maxDuration=120;
const failure=(e:unknown)=>Response.json({error:e instanceof ManzaError?e.message:"L’opération Manza n’a pas pu être terminée. Vérifiez son statut avant de réessayer."},{status:e instanceof ManzaError?e.status:503});
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{const scope=await manzaScope(request.nextUrl.searchParams.get("dossierId")),{id}=await params;return Response.json(await getManzaInvoice(scope,id),{headers:{"Cache-Control":"no-store"}});}catch(e){return failure(e);}
}
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 if(request.headers.get("origin")&&request.headers.get("origin")!==request.nextUrl.origin)return new Response("Forbidden",{status:403});
 const rate=await checkRateLimit(getClientIp(request),"manza/invoice",{maxAttempts:20,windowMs:60000,blockMs:60000});if(!rate.allowed)return tooManyRequests(rate,20,"Trop de demandes Manza.");
 try{const body=await request.json(),scope=await manzaScope(typeof body.dossierId==="string"?body.dossierId:null),{id}=await params;
  const link=body.operation==="create"?await createManzaInvoiceLink(scope,id):await actOnManzaInvoice(scope,id,String(body.operation));
  return Response.json({link});
 }catch(e){return failure(e);}
}
