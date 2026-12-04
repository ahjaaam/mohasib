import {beforeEach,describe,it,expect,vi} from "vitest";
const m=vi.hoisted(()=>({admin:vi.fn(),userDb:vi.fn(),owner:vi.fn(),can:vi.fn(),request:vi.fn(),tokens:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:m.admin}));
vi.mock("@/lib/supabase/server",()=>({createClient:m.userDb}));
vi.mock("@/lib/account-owner",()=>({resolveAccountOwnerId:m.owner}));
vi.mock("@/lib/rbac",()=>({can:m.can}));
vi.mock("@/lib/email-oauth",()=>({encodeTokenPayload:(v:any)=>`aes256gcm:${JSON.stringify(v)}`,decodeTokenPayload:(v:string)=>JSON.parse(v.slice(10))}));
vi.mock("./youcan-api.server",()=>({youCanRequest:m.request,youCanTokens:m.tokens}));
import {activeYouCan,connectYouCan,disconnectYouCan,handleYouCanWebhook,processYouCanWebhook,readYouCan,syncYouCan,youCanScope,youCanStatus} from "./youcan.server";
const scope={actorId:"actor",ownerId:"owner",companyId:"company",dossierId:null,key:"company:business"};
const order={id:"order-1",ref:"001",currency:"MAD",total:100,vat:0,created_at:"2026-10-10T10:00:00Z",updated_at:"2026-11-04T10:00:00Z",payment:{status_object:{slug:"paid"}},variants:[]};
let tables:Record<string,any[]>,rpcCalls:any[],failSave:boolean;
const credentials={access_token:"private-access",refresh_token:"private-refresh",expires_at:Date.now()+86400000};
function query(table:string){
 let mode="select",patch:any,limit=Infinity;const conditions:Array<(r:any)=>boolean>=[];
 const run=()=>{
  let rows=(tables[table]??=[]).filter(r=>conditions.every(test=>test(r))).slice(0,limit);
  if(mode==="update") rows.forEach(r=>Object.assign(r,structuredClone(patch)));
  if(mode==="upsert") {const prior=tables[table].find(r=>r.connection_id===patch.connection_id&&r.event_hash===patch.event_hash);if(prior)return{data:[structuredClone(prior)],error:null};mode="insert";}
  if(mode==="insert") {rows=[{id:"new",sync_page:1,history_complete:false,...structuredClone(patch)}];tables[table].push(...rows);}
  return {data:structuredClone(rows),error:null,count:rows.length};
 };
 const q:any={select:()=>q,eq:(k:string,v:any)=>{conditions.push(r=>r[k]===v);return q;},is:(k:string,v:any)=>{conditions.push(r=>(r[k]??null)===v);return q;},or:()=>{conditions.push(r=>!r.locked_until||Date.parse(r.locked_until)<Date.now());return q;},limit:(n:number)=>{limit=n;return q;},order:()=>q,update:(v:any)=>{mode="update";patch=v;return q;},insert:(v:any)=>{mode="insert";patch=v;return q;},upsert:(v:any)=>{mode="upsert";patch=v;return q;},maybeSingle:async()=>{const r=run();return {...r,data:r.data[0]??null};},single:async()=>{const r=run();return {...r,data:r.data[0]??null};},then:(resolve:any)=>Promise.resolve(run()).then(resolve)};return q;
}
beforeEach(()=>{
 vi.clearAllMocks();failSave=false;rpcCalls=[];
 tables={companies:[{id:"company",user_id:"owner"}],dossiers:[{id:"dossier",fiduciaire_user_id:"owner"}],user_memberships:[],youcan_connections:[{id:"connection",scope_key:scope.key,owner_id:"owner",company_id:"company",dossier_id:null,provider_store_id:"store",store_name:"Atlas",enabled:true,token_encrypted:`aes256gcm:${JSON.stringify(credentials)}`,sync_page:1,history_complete:false,connected_at:"2026-11-01T00:00:00Z",webhook_ready:true}],youcan_orders:[],youcan_webhook_receipts:[]};
 m.owner.mockResolvedValue("owner");m.can.mockResolvedValue(true);m.userDb.mockResolvedValue({auth:{getUser:async()=>({data:{user:{id:"actor"}}})}});
 m.admin.mockReturnValue({from:query,rpc:async(name:string,args:any)=>{rpcCalls.push({name,args});if(name==="youcan_save_orders"){
  if(failSave)return{error:{},data:null};
  const c=tables.youcan_connections.find(r=>r.id===args.p_connection);
  if(!c?.enabled||c.lease_token!==args.p_lease)return{error:{},data:null};
  for(const row of args.p_orders){const prior=tables.youcan_orders.find(r=>r.provider_order_id===row.provider_order_id);if(!prior)tables.youcan_orders.push(row);else if(prior.provider_updated_at<=row.provider_updated_at)Object.assign(prior,row);}
  if(args.p_finish){c.sync_page=1;c.history_complete=true;}else if(args.p_next_page)c.sync_page=args.p_next_page;
  return{error:null,data:null};
 }return{error:null,data:name==="youcan_order_page"?{orders:tables.youcan_orders,offset:0,next_offset:null}:[]};}});
 m.request.mockResolvedValue({data:[order],meta:{pagination:{current_page:1,total_pages:1}}});
});
describe("scoped YouCan import",()=>{
 it("requires authentication, scoped permissions and the correct portal dossier",async()=>{
  expect(await youCanScope(null)).toMatchObject(scope);
  m.can.mockResolvedValue(false);await expect(youCanScope(null,true)).rejects.toMatchObject({status:403});m.can.mockResolvedValue(true);
  tables.user_memberships=[{user_id:"actor",role_name:"client_portal",status:"active",dossier_id:"dossier"}];await expect(youCanScope(null)).rejects.toMatchObject({status:403});expect((await youCanScope("dossier")).key).toBe("company:dossier");
 });
 it("does not expose credentials in public connection status or another dossier",async()=>{
  expect(JSON.stringify(await youCanStatus(scope))).not.toContain("private-");
  expect(await activeYouCan({...scope,key:"company:dossier",dossierId:"dossier"})).toBeNull();
 });
 it("imports provider orders once, resumes pages, and never creates invoices or payments",async()=>{
  m.request.mockImplementation(async(path:string)=>({data:[order],meta:{pagination:{current_page:path.includes("page=2")?2:1,total_pages:2}}}));
  expect(await syncYouCan("connection","https://mohasib.example",1)).toEqual({imported:1,complete:false});expect(tables.youcan_connections[0].sync_page).toBe(2);
  expect(await syncYouCan("connection","https://mohasib.example",1)).toEqual({imported:1,complete:true});expect(tables.youcan_orders).toHaveLength(1);expect(tables.youcan_connections[0].history_complete).toBe(true);
  expect(tables).not.toHaveProperty("invoices");expect(tables).not.toHaveProperty("invoice_payments");
 });
 it("does not advance the cursor when a page cannot be saved",async()=>{
  failSave=true;await expect(syncYouCan("connection","https://mohasib.example")).rejects.toMatchObject({status:503});expect(tables.youcan_connections[0].sync_page).toBe(1);expect(tables.youcan_connections[0].history_complete).toBe(false);expect(tables.youcan_connections[0].lease_token).toBeNull();
 });
 it("prevents concurrent refresh/sync and rejects data returned after disconnection",async()=>{
  tables.youcan_connections[0].locked_until=new Date(Date.now()+60000).toISOString();await expect(syncYouCan("connection","https://mohasib.example")).rejects.toMatchObject({status:409});
  tables.youcan_connections[0].locked_until=null;m.request.mockImplementation(async()=>{await disconnectYouCan(scope);return{data:[order],meta:{pagination:{current_page:1,total_pages:1}}};});
  await expect(syncYouCan("connection","https://mohasib.example")).rejects.toMatchObject({status:503});expect(tables.youcan_orders).toHaveLength(0);
 });
 it("refreshes expired credentials under the connection lease",async()=>{
  tables.youcan_connections[0].token_encrypted=`aes256gcm:${JSON.stringify({...credentials,expires_at:1})}`;m.tokens.mockResolvedValue({...credentials,access_token:"renewed"});await syncYouCan("connection","https://mohasib.example");expect(m.tokens).toHaveBeenCalledWith({grant_type:"refresh_token",refresh_token:"private-refresh"});expect(m.request).toHaveBeenCalledWith(expect.stringContaining("/orders"),"renewed");
 });
 it("refuses linking a store already associated with a different scope",async()=>{
  m.request.mockResolvedValue({store_id:"store",name:"Atlas"});tables.youcan_connections[0].scope_key="other:business";
  await expect(connectYouCan(scope,credentials)).rejects.toMatchObject({status:409});
 });
 it("retains provider definitions, coverage and currency-separated summary parameters",async()=>{
  const result=await readYouCan(scope,{period:"custom",date_from:"2026-10-01",date_to:"2026-10-31"},true);
  expect(result).toMatchObject({history_complete:false,boutique:"Atlas"});expect(result.definition).toContain("ni encaissements");expect(rpcCalls[0].args).toMatchObject({p_connection:"connection",p_from:"2026-10-01",p_to:"2026-10-31"});
 });
 it("re-fetches signed webhook orders, ignores old/duplicate events and checks store identity",async()=>{
  const event={event_name:"order.updated",event_happened_at:"2026-11-04T12:00:00Z",data:{id:"order-1",store_id:"store"}};m.request.mockResolvedValue({data:order});
  const pending=await handleYouCanWebhook("connection",JSON.stringify(event),event);expect(m.request).not.toHaveBeenCalled();await processYouCanWebhook(pending!.id,pending!.hash);await handleYouCanWebhook("connection",JSON.stringify(event),event);await processYouCanWebhook(pending!.id,pending!.hash);expect(m.request).toHaveBeenCalledTimes(1);expect(tables.youcan_webhook_receipts).toHaveLength(1);
  await expect(handleYouCanWebhook("connection","other",{...event,data:{...event.data,store_id:"other"}})).rejects.toMatchObject({status:403});
  await handleYouCanWebhook("connection","old",{...event,event_happened_at:"2026-10-01T00:00:00Z"});expect(m.request).toHaveBeenCalledTimes(1);
 });
 it("keeps a durable notification pending if provider or database work fails",async()=>{
  const event={event_name:"order.paid",event_happened_at:"2026-11-04T12:00:00Z",data:{id:"order-1",store_id:"store"}};
  const pending=await handleYouCanWebhook("connection",JSON.stringify(event),event);
  m.request.mockRejectedValueOnce(new Error("provider unavailable"));await expect(processYouCanWebhook(pending!.id,pending!.hash)).rejects.toThrow();expect(tables.youcan_webhook_receipts[0].completed_at).toBeUndefined();
  m.request.mockResolvedValue({data:order});await processYouCanWebhook(pending!.id,pending!.hash);expect(tables.youcan_webhook_receipts[0].completed_at).toBeTruthy();
 });
 it("disables credentials on uninstall and preserves imported history",async()=>{
  tables.youcan_orders.push(order);await handleYouCanWebhook("connection","uninstall",{event_name:"app.uninstalled",event_happened_at:"2026-11-04T12:00:00Z",data:{store_id:"store"}});expect(tables.youcan_connections[0]).toMatchObject({enabled:false,token_encrypted:null});expect(tables.youcan_orders).toHaveLength(1);
 });
});
