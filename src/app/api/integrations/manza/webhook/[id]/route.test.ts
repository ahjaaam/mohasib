import {beforeEach,describe,it,expect,vi} from "vitest";
import {NextRequest} from "next/server";
import {createHmac} from "node:crypto";
const m=vi.hoisted(()=>({db:vi.fn(),enqueue:vi.fn(),process:vi.fn(),after:vi.fn()}));
vi.mock("next/server",async original=>({...await original<typeof import("next/server")>(),after:m.after}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:m.db}));
vi.mock("@/lib/email-oauth",()=>({decodeTokenPayload:()=>({secret:"secret"})}));
vi.mock("@/lib/manza",async()=>import("../../../../../../lib/manza"));
vi.mock("@/lib/manza.server",()=>({enqueueManzaEvent:m.enqueue,processManzaEvent:m.process}));
import {POST} from "./route";
const id="12345678-1234-1234-1234-123456789abc";
let connection:any;
beforeEach(()=>{vi.clearAllMocks();connection={enabled:true,webhook_secret_encrypted:"encrypted"};const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:connection,error:null})};m.db.mockReturnValue({from:()=>q});m.enqueue.mockResolvedValue({connectionId:id,eventId:"event"});m.process.mockResolvedValue(undefined);});
function request(raw:string,stamp=String(Math.floor(Date.now()/1000)),signature?:string){return new NextRequest(`https://mohasib.example/api/integrations/manza/webhook/${id}`,{method:"POST",headers:{"x-manza-timestamp":stamp,"x-manza-signature":signature ?? createHmac("sha256","secret").update(`${stamp}.${raw}`).digest("hex"),"x-manza-event-id":"event"},body:raw});}
describe("authenticated durable Manza notifications",()=>{
 it("validates the timestamp signature before persisting and acknowledges before processing",async()=>{const raw='{"event":"payment_link.paid", "data":{}}';expect((await POST(request(raw),{params:Promise.resolve({id})})).status).toBe(200);expect(m.enqueue).toHaveBeenCalledWith(id,"event",raw,JSON.parse(raw));expect(m.process).not.toHaveBeenCalled();await m.after.mock.calls[0][0]();expect(m.process).toHaveBeenCalledWith(id,"event");});
 it("rejects stale signatures and wrong secrets without writing any event",async()=>{expect((await POST(request('{}',String(Math.floor(Date.now()/1000)-301)),{params:Promise.resolve({id})})).status).toBe(401);expect((await POST(request('{}',undefined,"0".repeat(64)),{params:Promise.resolve({id})})).status).toBe(401);expect(m.enqueue).not.toHaveBeenCalled();});
 it("does not acknowledge an event that was not durably saved",async()=>{m.enqueue.mockRejectedValue(new Error("database down"));expect((await POST(request('{}'),{params:Promise.resolve({id})})).status).toBe(503);expect(m.after).not.toHaveBeenCalled();});
 it("stops deliveries after disconnection",async()=>{connection.enabled=false;expect((await POST(request('{}'),{params:Promise.resolve({id})})).status).toBe(410);expect(m.enqueue).not.toHaveBeenCalled();});
});
