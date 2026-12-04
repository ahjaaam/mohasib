import {beforeEach,describe,it,expect,vi} from "vitest";
const mocks=vi.hoisted(()=>({client:vi.fn(),can:vi.fn(),owner:vi.fn(),audit:vi.fn()}));
vi.mock("server-only",()=>({}));
vi.mock("@/lib/supabase/server",()=>({createClient:mocks.client}));
vi.mock("@/lib/account-owner",()=>({resolveAccountOwnerId:mocks.owner}));
vi.mock("@/lib/rbac",()=>({can:mocks.can}));
vi.mock("@/lib/audit",()=>({logAudit:mocks.audit}));
import {searchTransactions,getTransaction,searchArchive,updateBusinessMetadata,loadBusinessExport,prepareBusinessExport} from "./chat-business.server";
import {csvFile,exportFilters} from "./chat-business";
const id="00000000-0000-4000-8000-000000000001",otherId="00000000-0000-4000-8000-000000000002";
const stamp="2026-11-05T10:00:00.000Z",scope={actorId:"actor",ownerId:"owner",companyId:"company",dossierId:null as string|null};
type Row=Record<string,any>;
let tables:Record<string,Row[]>,fail:string|null,race:boolean;
let calls:Array<{table:string;op:string;key?:string;value?:unknown}>;
function from(table:string){
 const filters:Array<(r:Row)=>boolean>=[],sorts:Array<[string,boolean]>=[];let start=0,end=Infinity,changes:Row|undefined;
 function result(){
  if(fail===table)return{data:null,error:{message:"private database error"}};
  const rows=(tables[table]??[]).filter(r=>filters.every(f=>f(r))).sort((a,b)=>{for(const[k,ascending]of sorts){const n=String(a[k]).localeCompare(String(b[k]));if(n)return ascending?n:-n;}return 0;}).slice(start,end+1);
  if(changes){if(race)return{data:[],error:null};for(const r of rows)Object.assign(r,changes);}
  return{data:rows.map(r=>({...r})),error:null};
 }
 const b:any={
  select:()=>b,eq:(k:string,v:unknown)=>{calls.push({table,op:"eq",key:k,value:v});filters.push(r=>r[k]===v);return b;},
  is:(k:string,v:unknown)=>{filters.push(r=>(r[k]??null)===v);return b;},neq:(k:string,v:unknown)=>{filters.push(r=>r[k]!==v);return b;},
  gte:(k:string,v:unknown)=>{filters.push(r=>r[k]>=v!);return b;},lte:(k:string,v:unknown)=>{filters.push(r=>r[k]<=v!);return b;},lt:(k:string,v:unknown)=>{filters.push(r=>r[k]<v!);return b;},
  ilike:(k:string,p:string)=>{const regex=new RegExp("^"+p.replace(/\\([\\%_])|([%_])|([.*+?^${}()|[\]\\])/g,(_m,escaped,wild,meta)=>escaped?escaped.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"):wild==="%"?".*":wild==="_"?".":`\\${meta}`)+"$","i");filters.push(r=>regex.test(String(r[k]??"")));return b;},
  or:()=>{filters.push(r=>r.is_validated===true||(r.source_type!=null&&r.source_type!=="manual"));return b;},
  order:(k:string,o?:{ascending?:boolean})=>{sorts.push([k,o?.ascending!==false]);return b;},range:(a:number,z:number)=>{start=a;end=z;return b;},
  update:(data:Row)=>{changes=data;calls.push({table,op:"update"});return b;},maybeSingle:async()=>{const res=result();return{...res,data:res.data?.[0]??null};},then:(resolve:any)=>Promise.resolve(result()).then(resolve)
 };return b;
}
function tx(extra:Row={}){return{id,user_id:"owner",dossier_id:null,date:"2026-09-20",description:"Abonnement",type:"expense",amount:200,currency:"MAD",category:"Logiciel",workflow_status:"imported",updated_at:stamp,...extra};}
function doc(extra:Row={}){return{id,user_id:"owner",dossier_id:null,name:"Contrat bail",file_name:"bail.pdf",document_category:"Contrat",created_at:stamp,updated_at:stamp,...extra};}
beforeEach(()=>{vi.clearAllMocks();tables={transactions:[],company_documents:[],invoice_payments:[],ecritures_comptables:[],receipts:[],invoices:[]};calls=[];fail=null;race=false;mocks.owner.mockResolvedValue("owner");mocks.can.mockResolvedValue(true);mocks.client.mockResolvedValue({auth:{getUser:async()=>({data:{user:{id:"actor"}}})},from});});
describe("business tools",()=>{
 it("finds old transactions with exact scope, literal wildcards, filters, pagination and real currency",async()=>{
  tables.transactions=[tx({description:"Abonnement 100%_",currency:"EUR"}),tx({id:otherId,description:"Abonnement 100%_",currency:"EUR"}),tx({id:"foreign",user_id:"other"}),tx({id:"dossier",dossier_id:"dossier"}),tx({id:"recent",date:"2026-11-01"})];
  const a=await searchTransactions({query:"100%_",date_from:"2026-09-01",date_to:"2026-09-30",limit:1,currency:"EUR"},scope);
  const b=await searchTransactions({query:"100%_",limit:1,currency:"EUR",offset:1},scope);
  expect(a).toMatchObject({next_offset:1,truncated:true,transactions:[{id,currency:"EUR",lien:`/transactions?transaction_id=${id}`}]});expect(b.transactions[0].id).toBe(otherId);expect(b.next_offset).toBeNull();
 });
 it("does not bypass read permissions or actor identity",async()=>{mocks.can.mockResolvedValue(false);await expect(searchTransactions({},scope)).rejects.toThrow("accès");expect(calls).toEqual([]);mocks.can.mockResolvedValue(true);mocks.owner.mockResolvedValue("different");await expect(searchArchive({},scope)).rejects.toThrow("refusé");expect(calls).toEqual([]);});
 it("uses the dossier scope without leaking other dossiers or the business",async()=>{tables.transactions=[tx(),tx({id:otherId,dossier_id:"dossier"}),tx({id:"else",dossier_id:"different"})];expect((await searchTransactions({}, {...scope,dossierId:"dossier"})).transactions.map(r=>r.id)).toEqual([otherId]);});
 it("loads allocations by company scope and distinguishes confirmed and proposed records",async()=>{
  tables.transactions=[tx()];tables.invoice_payments=[{id:"p",transaction_id:id,company_id:"company",dossier_id:null,invoice_id:otherId,allocation_status:"proposed",montant:10},{id:"foreign",transaction_id:id,company_id:"other",dossier_id:null}];
  const res=await getTransaction({transaction_id:id},scope);expect(res.allocations).toHaveLength(1);expect(res.allocations?.[0]).toMatchObject({allocation_status:"proposed",lien:`/factures/${otherId}`});expect(calls.some(c=>c.table==="invoice_payments"&&c.key==="user_id")).toBe(false);
 });
 it("withholds receipt allocations if document access is absent",async()=>{tables.transactions=[tx()];tables.invoice_payments=[{transaction_id:id,company_id:"company",dossier_id:null,inbox_item_id:otherId}];mocks.can.mockImplementation(async(_ctx,resource)=>resource!=="document");expect((await getTransaction({transaction_id:id},scope)).allocations).toEqual([]);});
 it("returns no allocations when invoice access is absent",async()=>{tables.transactions=[tx()];mocks.can.mockImplementation(async(_ctx,r)=>r!=="invoice");expect((await getTransaction({transaction_id:id},scope)).allocations).toBeNull();});
 it("filters archive calendar dates using Casablanca midnight in normal time",async()=>{
  tables.company_documents=[doc({id:"before",created_at:"2026-11-04T22:59:59Z"}),doc({created_at:"2026-11-04T23:00:00Z"}),doc({id:otherId,created_at:"2026-11-05T22:59:59Z"}),doc({id:"after",created_at:"2026-11-05T23:00:00Z"})];
  const res=await searchArchive({date_from:"2026-11-05",date_to:"2026-11-05"},scope);expect(res.documents.map(r=>r.id)).toEqual([otherId,id]);expect(res.documents[0].lien_fichier).toBe(`/api/archive/documents/${otherId}/content`);
 });
 it("handles Ramadan UTC+0 date boundaries",async()=>{tables.company_documents=[doc({id:"before",created_at:"2026-02-19T23:59:59Z"}),doc({created_at:"2026-02-20T00:00:00Z"}),doc({id:"after",created_at:"2026-02-21T00:00:00Z"})];expect((await searchArchive({date_from:"2026-02-20",date_to:"2026-02-20"},scope)).documents.map(r=>r.id)).toEqual([id]);});
 it("searches invoice/purchase archives with protected file routes",async()=>{tables.receipts=[doc()];tables.invoices=[{...doc(),invoice_number:"F-001",issue_date:"2026-11-05"}];expect((await searchArchive({kind:"purchase"},scope)).documents[0].lien_fichier).toBe(`/api/receipts/${id}/content`);expect((await searchArchive({kind:"invoice"},scope)).documents[0].lien_fichier).toContain(`/api/invoices/${id}/pdf`);await expect(searchArchive({kind:"invoice",expires_before:"2026-11-05"},scope)).rejects.toThrow("catégorie");});
 it("updates only requested metadata and audits successful changes",async()=>{tables.company_documents=[doc({notes:"keep"})];const r=await updateBusinessMetadata("document",{id,expected_updated_at:stamp,changes:{name:"Bail 2026"}},scope);expect(r).toMatchObject({statut:"metadata_updated",document:{name:"Bail 2026",notes:"keep"}});expect(mocks.audit).toHaveBeenCalledOnce();});
 it("refuses financial changes, stale versions, posted movements and races",async()=>{
  tables.transactions=[tx()];await expect(updateBusinessMetadata("transaction",{id,expected_updated_at:stamp,changes:{amount:1}},scope)).rejects.toThrow();
  await expect(updateBusinessMetadata("transaction",{id,expected_updated_at:"2026-01-01T00:00:00Z",changes:{category:"Autre"}},scope)).rejects.toThrow("changé");
  tables.transactions[0].workflow_status="posted";await expect(updateBusinessMetadata("transaction",{id,expected_updated_at:stamp,changes:{category:"Autre"}},scope)).rejects.toThrow("comptabilisé");
  tables.transactions[0].workflow_status="imported";race=true;await expect(updateBusinessMetadata("transaction",{id,expected_updated_at:stamp,changes:{category:"Autre"}},scope)).rejects.toThrow("non confirmée");expect(tables.transactions[0].category).toBe("Logiciel");
 });
 it("requires write permission for metadata updates and rejects cross-owner IDs",async()=>{
  tables.company_documents=[doc()];mocks.can.mockImplementation(async(_ctx,_resource,action)=>action==="read");
  await expect(updateBusinessMetadata("document",{id,expected_updated_at:stamp,changes:{name:"Changed"}},scope)).rejects.toThrow("accès");expect(calls.filter(c=>c.op==="update")).toEqual([]);
  mocks.can.mockResolvedValue(true);tables.company_documents[0].user_id="foreign";
  await expect(updateBusinessMetadata("document",{id,expected_updated_at:stamp,changes:{name:"Changed"}},scope)).rejects.toThrow("introuvable");
 });
 it("reports committed metadata changes even if audit logging fails",async()=>{tables.transactions=[tx()];mocks.audit.mockRejectedValueOnce(new Error("unavailable"));expect(await updateBusinessMetadata("transaction",{id,expected_updated_at:stamp,changes:{category:"Autre"}},scope)).toMatchObject({statut:"metadata_updated",audit_recorded:false});});
 it("does not truncate exports at the database page limit",async()=>{tables.transactions=Array.from({length:1100},(_,i)=>tx({id:String(i)}));const r=await loadBusinessExport({kind:"transactions",date_from:"2026-09-01",date_to:"2026-09-30"},scope);expect(r.rows).toHaveLength(1100);});
 it("fails an export beyond its cap rather than publishing partial rows",async()=>{tables.transactions=Array.from({length:10001},(_,i)=>tx({id:String(i)}));await expect(prepareBusinessExport({kind:"transactions",date_from:"2026-09-01",date_to:"2026-09-30"},scope)).rejects.toThrow("10 000");});
 it("keeps dossier accounting entries whose company_id is null, and excludes all unvalidated entries",async()=>{
  tables.ecritures_comptables=[{id:"1",dossier_id:"d",company_id:null,date_ecriture:"2026-09-20",compte:"6111",debit:"0.10",credit:0,source_type:"transaction",is_validated:true,journal:"AC"},{id:"2",dossier_id:"d",company_id:null,date_ecriture:"2026-09-20",compte:"6111",debit:"0.20",credit:0,source_type:"manual",is_validated:true,journal:"AC"},{id:"3",dossier_id:"d",date_ecriture:"2026-09-20",source_type:"manual",is_validated:false}];
  const r=await loadBusinessExport({kind:"balance",date_from:"2026-09-01",date_to:"2026-09-30"},{...scope,dossierId:"d"});expect(r.rows).toEqual([["6111","",0.3,0,0.3,0]]);expect(r.definition).toContain("ouverture");
 });
 it("exports business journals only from this company and the requested journal",async()=>{
  tables.ecritures_comptables=[{id:"1",company_id:"company",dossier_id:null,date_ecriture:"2026-09-20",source_type:"invoice",is_validated:true,journal:"VT"},{id:"2",company_id:"other",dossier_id:null,date_ecriture:"2026-09-20",source_type:"invoice",is_validated:true,journal:"VT"},{id:"3",company_id:"company",dossier_id:null,date_ecriture:"2026-09-20",source_type:"receipt",is_validated:true,journal:"AC"}];
  const f={kind:"sales_journal",date_from:"2026-09-01",date_to:"2026-09-30"};expect((await loadBusinessExport(f,scope)).rows.map(r=>r[0])).toEqual(["1"]);
 });
 it("prepares encoded download parameters, exact scope and informative empty exports",async()=>{const r=await prepareBusinessExport({kind:"archive_inventory",date_from:"2026-09-01",date_to:"2026-09-30",format:"csv"},{...scope,dossierId:"d"});expect(r).toMatchObject({statut:"export_ready",nombre_lignes:0});expect(r.lien_telechargement).toContain("dossier_id=d");});
 it("rejects invalid dates, ranges, pagination, fields and hidden owner filters",async()=>{for(const f of [{date_from:"2026-02-30"},{date_from:"2026-11-01",date_to:"2026-10-01"},{offset:-1},{limit:21},{owner_id:"other"}])await expect(searchTransactions(f,scope)).rejects.toThrow();expect(exportFilters.safeParse({kind:"transactions",date_from:"2026-02-30",date_to:"2026-11-05"}).success).toBe(false);});
 it("fails closed on database errors",async()=>{fail="transactions";await expect(searchTransactions({},scope)).rejects.toThrow("chargées");});
 it("neutralizes CSV formulas, escapes delimiters/quotes, and preserves numeric values",()=>{const csv=csvFile(["Libellé","Montant"],[["=HYPERLINK(\"evil\")",-100],[" \t+CMD",25],["normal;ligne\ntexte",0]]);expect(csv).toContain('"\'=HYPERLINK(""evil"")";"-100"');expect(csv).toContain('"\' \t+CMD"');expect(csv).toContain('"normal;ligne\ntexte"');});
});
