import {beforeEach,it,expect,vi} from "vitest";
import {NextRequest} from "next/server";
import * as XLSX from "xlsx";
const m=vi.hoisted(()=>({load:vi.fn(),user:vi.fn(),access:vi.fn(),admin:vi.fn(),rate:vi.fn()}));
vi.mock("@/lib/supabase/server",()=>({createClient:async()=>({auth:{getUser:m.user}})}));
vi.mock("@/lib/supabase/admin",()=>({createAdminClient:m.admin}));
vi.mock("@/lib/account-owner",()=>({resolveAccountOwnerId:async()=>"owner"}));
vi.mock("@/lib/team",()=>({getUserAccessProfile:m.access}));
vi.mock("@/lib/rate-limit",()=>({checkRateLimit:m.rate,getClientIp:()=>"ip",tooManyRequests:()=>Response.json({error:"rate"},{status:429})}));
vi.mock("@/lib/chat-business.server",()=>({loadBusinessExport:m.load}));
vi.mock("@/lib/chat-business",async()=>import("../../../../lib/chat-business"));
vi.mock("@/lib/content-disposition",async()=>import("../../../../lib/content-disposition"));
import {GET} from "./route";
const dossier="00000000-0000-4000-8000-000000000001";
let allowedDossier:boolean;
function request(extra=""){return new NextRequest(`https://app.mohasibai.com/api/chat/business-export?kind=transactions&date_from=2026-09-01&date_to=2026-09-30${extra}`);}
beforeEach(()=>{
 vi.clearAllMocks();allowedDossier=true;m.user.mockResolvedValue({data:{user:{id:"actor"}}});m.access.mockResolvedValue({roleName:"collaborateur"});m.rate.mockResolvedValue({allowed:true});
 m.admin.mockReturnValue({from:(table:string)=>{const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data:table==="companies"?{id:"company"}:table==="dossiers"?(allowedDossier?{id:dossier}:null):{dossier_id:dossier},error:null})};return q;}});
 m.load.mockImplementation(async(filters,scope)=>({filters,headers:["Libellé","Montant"],rows:[["=HYPERLINK(\"bad\")",100],["Conseil",200]],definition:`Mouvements ${scope.ownerId}`}));
});
it("requires login and rate limits before querying exports",async()=>{m.user.mockResolvedValueOnce({data:{user:null}});expect((await GET(request())).status).toBe(401);expect(m.load).not.toHaveBeenCalled();m.rate.mockResolvedValue({allowed:false});expect((await GET(request())).status).toBe(429);});
it("rejects invalid periods, export types and dossier identifiers",async()=>{for(const suffix of ["&date_to=2026-02-30","&kind=arbitrary","&dossier_id=invalid"]){expect((await GET(request(suffix))).status).toBe(400);}expect(m.load).not.toHaveBeenCalled();});
it("returns actual Excel bytes with text cells, metadata and attachment headers",async()=>{
 const response=await GET(request());expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("private, no-store");expect(response.headers.get("content-disposition")).toContain('attachment; filename="Mohasib_transactions_2026-09-01_2026-09-30.xlsx"');
 const book=XLSX.read(await response.arrayBuffer());expect(book.SheetNames).toEqual(["Données","Informations"]);expect(book.Sheets["Données"].A2).toMatchObject({t:"s",v:'=HYPERLINK("bad")'});expect(book.Sheets["Données"].A2.f).toBeUndefined();expect(book.Sheets["Données"].B2.v).toBe(100);
 expect(m.load).toHaveBeenCalledWith(expect.objectContaining({format:"xlsx"}),{actorId:"actor",ownerId:"owner",companyId:"company",dossierId:null});
});
it("creates CSV with formula neutralization",async()=>{const res=await GET(request("&format=csv"));expect(res.headers.get("content-type")).toContain("text/csv");expect(await res.text()).toContain('"\'=HYPERLINK(""bad"")"');});
it("rejects foreign dossiers and mismatched portal scope",async()=>{allowedDossier=false;expect((await GET(request(`&dossier_id=${dossier}`))).status).toBe(403);m.access.mockResolvedValue({roleName:"client_portal"});expect((await GET(request())).status).toBe(403);expect(m.load).not.toHaveBeenCalled();});
it("propagates an allowed dossier into fresh export authorization",async()=>{expect((await GET(request(`&dossier_id=${dossier}`))).status).toBe(200);expect(m.load).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({dossierId:dossier}));});
it("does not publish a file or expose database details after generation failure",async()=>{m.load.mockRejectedValue(new Error("postgres column secret"));const res=await GET(request());expect(res.status).toBe(400);expect(res.headers.get("content-disposition")).toBeNull();expect(await res.text()).not.toContain("secret");});
