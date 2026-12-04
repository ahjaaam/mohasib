import { beforeEach,afterEach,describe,expect,it,vi } from "vitest";
import { NextRequest } from "next/server";
import { createHmac } from "node:crypto";
const handle=vi.hoisted(()=>vi.fn());
const jobs=vi.hoisted(()=>({after:vi.fn(),process:vi.fn()}));
vi.mock("next/server",async original=>({...await original<typeof import("next/server")>(),after:jobs.after}));
vi.mock("@/lib/youcan",async()=>import("../../../../../../lib/youcan"));
vi.mock("@/lib/youcan.server",()=>({handleYouCanWebhook:handle,processYouCanWebhook:jobs.process}));
import { POST } from "./route";
const id="12345678-1234-1234-1234-123456789abc";
beforeEach(()=>{vi.stubEnv("YOUCAN_CLIENT_SECRET","secret");jobs.after.mockReset();jobs.process.mockReset();handle.mockReset();handle.mockResolvedValue(undefined);});
afterEach(()=>vi.unstubAllEnvs());
function request(body:string,signed=true){return new NextRequest("https://mohasib.example/api/integrations/youcan/webhook/"+id,{method:"POST",headers:{"Content-Type":"application/json",...(signed?{"X-YOUCAN-SIGNATURE":createHmac("sha256","secret").update(body).digest("hex")}: {})},body});}
describe("signed YouCan webhook receiver",()=>{
 it("rejects unsigned and altered deliveries before any database/provider work",async()=>{
  expect((await POST(request('{"event_name":"order.paid"}',false),{params:Promise.resolve({id})})).status).toBe(401);expect(handle).not.toHaveBeenCalled();
 });
 it("passes verified raw bytes and the opaque connection to the importer",async()=>{
  const raw='{"event_name":"order.updated", "data":{"id":"order-1"}}';expect((await POST(request(raw),{params:Promise.resolve({id})})).status).toBe(200);expect(handle).toHaveBeenCalledWith(id,raw,JSON.parse(raw));
 });
 it("acknowledges durable notifications before the provider lookup runs",async()=>{
  handle.mockResolvedValue({id,hash:"hash"});expect((await POST(request('{}'),{params:Promise.resolve({id})})).status).toBe(200);expect(jobs.after).toHaveBeenCalledTimes(1);expect(jobs.process).not.toHaveBeenCalled();await jobs.after.mock.calls[0][0]();expect(jobs.process).toHaveBeenCalledWith(id,"hash");
 });
 it("requests redelivery if the importer has not saved the order",async()=>{
  handle.mockRejectedValue(new Error("database unavailable"));expect((await POST(request('{}'),{params:Promise.resolve({id})})).status).toBe(503);
 });
 it("limits unsigned payload size",async()=>{
  expect((await POST(request('x'.repeat(1000001),false),{params:Promise.resolve({id})})).status).toBe(413);expect(handle).not.toHaveBeenCalled();
 });
});
