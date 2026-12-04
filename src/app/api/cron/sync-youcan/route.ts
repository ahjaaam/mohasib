import { NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncYouCan,processYouCanWebhook } from "@/lib/youcan.server";
import { appOrigin } from "@/lib/email-oauth";
export const maxDuration = 120;
export async function GET(request:NextRequest) {
  const expected = process.env.CRON_SECRET ? Buffer.from(`Bearer ${process.env.CRON_SECRET}`) : null;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  if (!expected || actual.length!==expected.length || !timingSafeEqual(actual,expected)) return new Response("Unauthorized",{ status:401 });
  const rows = await createAdminClient().from("youcan_connections").select("id").eq("enabled",true).order("last_attempt_at",{ ascending:true,nullsFirst:true }).limit(10);
  if (rows.error) return new Response("Sync unavailable",{ status:503 });
  const start=Date.now(); let synced=0,failed=0;
  const pending=await createAdminClient().from("youcan_webhook_receipts").select("connection_id,event_hash").is("completed_at",null).order("last_attempt_at",{ascending:true,nullsFirst:true}).limit(10);
  if(pending.error) return new Response("Queue unavailable",{status:503});
  for(const receipt of pending.data ?? []) {if(Date.now()-start>45000) break;try {await processYouCanWebhook(receipt.connection_id,receipt.event_hash);}catch{failed++;}}
  for(const row of rows.data ?? []) { if(Date.now()-start>45000) break; try { await syncYouCan(row.id,appOrigin(request)); synced++; } catch { failed++; } }
  return Response.json({ synced,failed });
}
