import {NextRequest,after} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {decodeTokenPayload} from "@/lib/email-oauth";
import {verifyManzaSignature,ManzaError} from "@/lib/manza";
import {enqueueManzaEvent,processManzaEvent} from "@/lib/manza.server";
export const maxDuration=120;
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
 try{
  const {id}=await params;if(!/^[a-f0-9-]{36}$/i.test(id))return new Response("Invalid connection",{status:400});
  const connection=await createAdminClient().from("manza_connections").select("enabled,webhook_secret_encrypted").eq("id",id).maybeSingle();
  if(connection.error)return new Response("Unavailable",{status:503});if(!connection.data?.enabled)return new Response("Disconnected",{status:410});
  if(!connection.data.webhook_secret_encrypted)return new Response("Not configured",{status:503});
  const reader=request.body?.getReader();if(!reader)return new Response("Invalid body",{status:400});const chunks:Uint8Array[]=[];let size=0;
  while(true){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;if(size>1000000){await reader.cancel();return new Response("Too large",{status:413});}chunks.push(next.value);}
  const raw=Buffer.concat(chunks).toString("utf8"),secret=decodeTokenPayload<{secret:string}>(connection.data.webhook_secret_encrypted).secret;
  const signature=request.headers.get("x-manza-signature") ?? request.headers.get("x-zazu-signature"),timestamp=request.headers.get("x-manza-timestamp") ?? request.headers.get("x-zazu-timestamp");
  if(!verifyManzaSignature(raw,signature,timestamp,secret))return new Response("Invalid signature",{status:401});
  const eventId=request.headers.get("x-manza-event-id") ?? request.headers.get("x-zazu-event-id");if(!eventId)return new Response("Missing event ID",{status:400});
  const pending=await enqueueManzaEvent(id,eventId,raw,JSON.parse(raw));
  if(pending)after(async()=>{try{await processManzaEvent(pending.connectionId,pending.eventId);}catch{console.error("[manza] A durable payment notification is pending retry.");}});
  return Response.json({ok:true});
 }catch(e){return new Response("Notification not processed",{status:e instanceof ManzaError&&e.status===400?400:503});}
}
