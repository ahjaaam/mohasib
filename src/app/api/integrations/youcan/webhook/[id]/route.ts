import { NextRequest,after } from "next/server";
import { validYouCanSignature,YouCanError } from "@/lib/youcan";
import { handleYouCanWebhook,processYouCanWebhook } from "@/lib/youcan.server";
export const maxDuration = 120;
export async function POST(request: NextRequest,{ params }:{ params:Promise<{ id:string }> }) {
  try {
    const reader = request.body?.getReader();
    if (!reader) return new Response("Invalid body",{ status:400 });
    const chunks:Uint8Array[]=[]; let size=0;
    while(true) { const next=await reader.read(); if(next.done) break; size+=next.value.byteLength; if(size>1_000_000) { await reader.cancel(); return new Response("Payload too large",{ status:413 }); } chunks.push(next.value); }
    const raw = Buffer.concat(chunks).toString("utf8");
    if (!validYouCanSignature(raw,request.headers.get("x-youcan-signature"),process.env.YOUCAN_CLIENT_SECRET ?? "")) return new Response("Invalid signature",{ status:401 });
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Invalid connection",{ status:400 });
    const pending = await handleYouCanWebhook(id,raw,JSON.parse(raw));
    if(pending) after(async()=>{try{await processYouCanWebhook(pending.id,pending.hash);}catch{console.error("[youcan] A queued notification will be retried by scheduled synchronization.");}});
    return Response.json({ ok:true });
  } catch(error) { return new Response("Delivery must be retried",{ status:error instanceof YouCanError && error.status===400 ? 400 : 503 }); }
}
