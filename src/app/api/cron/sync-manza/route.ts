import {NextRequest} from "next/server";
import {timingSafeEqual} from "node:crypto";
import {createAdminClient} from "@/lib/supabase/admin";
import {processManzaEvent,pollManzaLink} from "@/lib/manza.server";
export const maxDuration=120;
export async function GET(request:NextRequest){
 const expected=process.env.CRON_SECRET?Buffer.from(`Bearer ${process.env.CRON_SECRET}`):null,actual=Buffer.from(request.headers.get("authorization") ?? "");
 if(!expected||actual.length!==expected.length||!timingSafeEqual(actual,expected))return new Response("Unauthorized",{status:401});
 const admin=createAdminClient(),start=Date.now();let refreshed=0,failed=0;
 const events=await admin.from("manza_webhook_events").select("connection_id,event_id").is("completed_at",null).order("last_attempt_at",{ascending:true,nullsFirst:true}).limit(10);
 if(events.error)return new Response("Queue unavailable",{status:503});
 for(const e of events.data ?? []){if(Date.now()-start>45000)break;try{await processManzaEvent(e.connection_id,e.event_id);refreshed++;}catch{failed++;}}
 const links=await admin.from("manza_invoice_links").select("id,manza_connections!inner(enabled)").eq("manza_connections.enabled",true).is("recorded_payment_id",null).in("state",["creating","unknown","active","clearing","settled"]).order("checked_at",{ascending:true,nullsFirst:true}).limit(5);
 if(links.error)return new Response("Polling unavailable",{status:503});
 for(const link of links.data ?? []){if(Date.now()-start>45000)break;try{await pollManzaLink(link.id);refreshed++;}catch{failed++;}}
 return Response.json({refreshed,failed});
}
