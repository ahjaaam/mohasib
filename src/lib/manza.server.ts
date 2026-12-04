import "server-only";
import { randomUUID,createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { can } from "@/lib/rbac";
import { encodeTokenPayload,decodeTokenPayload } from "@/lib/email-oauth";
import { getCustomerReceivables } from "@/lib/customer-receivables.server";
import { logAudit } from "@/lib/audit";
import { integrationsPath } from "./workspace-integrations";
import { ManzaError,manzaOrigin,normalizeManzaLink,manzaCents,type ManzaMode } from "./manza";
import { manzaRequest,manzaList } from "./manza-api.server";
export type ManzaScope={actorId:string;ownerId:string;companyId:string;dossierId:string|null;key:string};
export async function manzaScope(dossierId: string | null, manage = false): Promise<ManzaScope> {
  const db = await createClient(), admin = createAdminClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) throw new ManzaError("Connectez-vous pour accéder à Manza.", 401);
  const ownerId = await resolveAccountOwnerId(user.id);
  const company = await admin.from("companies").select("id").eq("user_id", ownerId).maybeSingle();
  if (company.error || !company.data) throw new ManzaError("Entreprise introuvable.", 403);
  const portal = await admin.from("user_memberships").select("dossier_id").eq("user_id", user.id).eq("role_name", "client_portal").eq("status", "active");
  if (portal.error || (portal.data?.length && (!dossierId || !portal.data.some((m: any) => m.dossier_id === dossierId)))) throw new ManzaError("Accès refusé à cet espace.", 403);
  if (dossierId) {
    const dossier = await admin.from("dossiers").select("id").eq("id", dossierId).eq("fiduciaire_user_id", ownerId).maybeSingle();
    if (dossier.error || !dossier.data) throw new ManzaError("Dossier introuvable.", 403);
  }
  const companyId = company.data.id;
  const ctx = { userId: user.id, companyId, dossierId, scope: dossierId ? "comptable_pro" as const : "business" as const };
  if (!await can(ctx, manage ? "settings" : "invoice", manage ? "update" : "read")) throw new ManzaError("Vous n’avez pas accès à cette intégration dans cet espace.", 403);
  return { actorId: user.id, ownerId, companyId, dossierId, key: `${companyId}:${dossierId ?? "business"}` };
}
export function protectManzaToken(value: unknown) {
  const encoded = encodeTokenPayload(value);
  if (!encoded.startsWith("aes256gcm:")) throw new ManzaError("Le chiffrement des connexions doit être configuré.", 503);
  return encoded;
}
export async function activeManza(scope:ManzaScope){
 const result=await createAdminClient().from("manza_connections").select("*").eq("scope_key",scope.key).eq("owner_id",scope.ownerId).eq("enabled",true).maybeSingle();
 if(result.error)throw new ManzaError("L’intégration Manza est indisponible. Vérifiez la configuration de Mohasib.",503);return result.data;
}
function credentials(row:any){
 if(row.api_origin!==manzaOrigin(row.mode))throw new ManzaError("La configuration Manza a changé. Reconnectez votre compte.",409);
 const data=decodeTokenPayload<{api_key:string}>(row.credentials_encrypted);if(!data.api_key)throw new ManzaError("Reconnectez votre compte Manza.",401);return data.api_key;
}
export async function withManzaLease<T>(id:string,work:(row:any,key:string,lease:string)=>Promise<T>):Promise<T>{
 const admin=createAdminClient(),lease=randomUUID(),now=new Date().toISOString();
 const result=await admin.from("manza_connections").update({lease_token:lease,locked_until:new Date(Date.now()+90000).toISOString()}).eq("id",id).eq("enabled",true).or(`locked_until.is.null,locked_until.lt.${now}`).select("*").maybeSingle();
 if(result.error)throw new ManzaError("Manza est momentanément indisponible.",503);if(!result.data)throw new ManzaError("Une opération Manza est déjà en cours, ou le compte est déconnecté.",409);
 try{return await work(result.data,credentials(result.data),lease);}
 finally{await admin.from("manza_connections").update({lease_token:null,locked_until:null}).eq("id",id).eq("lease_token",lease);}
}
export async function setupManzaWebhook(id:string,origin:string){
 if(!origin.startsWith("https://"))throw new ManzaError("Les notifications Manza nécessitent une adresse Mohasib HTTPS publique.",409);
 await withManzaLease(id,async(row,key,lease)=>{
  const reset=await createAdminClient().from("manza_connections").update({webhook_secret_encrypted:null}).eq("id",id).eq("lease_token",lease);
  if(reset.error)throw new ManzaError("Notifications indisponibles.",503);
  const url=`${origin}/api/integrations/manza/webhook/${id}`;
  const endpoints=await manzaList(row.api_origin,key,"/webhook_endpoints");
  const matches=endpoints.filter(e=>e.url===url);
  if(matches.length>1)throw new ManzaError("Plusieurs notifications Manza utilisent cette adresse. Vérifiez-les dans Manza.",409);
  const found=matches[0];
  let response:any;
  if(found){
   if(!["payment_link.paid","payment_link.payment_settled"].every(event=>found.events?.includes(event)))await manzaRequest(row.api_origin,key,`/webhook_endpoints/${encodeURIComponent(found.id)}`,{events:["payment_link.paid","payment_link.payment_settled"]},"PATCH");
   if(found.status!=="active")await manzaRequest(row.api_origin,key,`/webhook_endpoints/${encodeURIComponent(found.id)}/enable`,{});
   response=await manzaRequest(row.api_origin,key,`/webhook_endpoints/${encodeURIComponent(found.id)}/regenerate_secret`,{});
  }else response=await manzaRequest(row.api_origin,key,"/webhook_endpoints",{url,description:"Mohasib — paiements de factures",events:["payment_link.paid","payment_link.payment_settled"]});
  const endpoint=response.data ?? response;
  if(typeof endpoint.id!=="string"||typeof endpoint.signing_secret!=="string"||!endpoint.signing_secret)throw new ManzaError("Le secret des notifications Manza n’a pas pu être récupéré. Reprenez leur configuration.",502);
  const saved=await createAdminClient().from("manza_connections").update({webhook_id:endpoint.id,webhook_secret_encrypted:protectManzaToken({secret:endpoint.signing_secret}),notice:null}).eq("id",id).eq("lease_token",lease).eq("enabled",true).select("id").maybeSingle();
  if(saved.error||!saved.data)throw new ManzaError("Les notifications doivent être reconfigurées.",503);
 });
}
export async function connectManza(scope:ManzaScope,input:Record<string,unknown>,origin:string){
 const mode=input.mode;if(mode!=="sandbox"&&mode!=="live")throw new ManzaError("Choisissez le mode test ou production.");
 const key=typeof input.api_key==="string"?input.api_key.trim():"";if(!key||key.length>2000||/[\r\n]/.test(key))throw new ManzaError("Renseignez votre clé API Manza.");
 const apiOrigin=manzaOrigin(mode);
 const response=await manzaRequest(apiOrigin,key,"/entity"),entity=response.data ?? response;
 if(typeof entity.id!=="string"||typeof entity.name!=="string")throw new ManzaError("Le compte Manza n’a pas pu être identifié.",502);
 const accounts=(await manzaList(apiOrigin,key,"/accounts?status=open&currency_code=MAD")).filter(a=>a.currency_code==="MAD"&&a.status==="open");
 if(!accounts.length)throw new ManzaError("Aucun compte Manza ouvert en MAD n’est disponible.",409);
 const account=accounts.find(a=>a.id===input.account_id) ?? (!input.account_id&&accounts.length===1?accounts[0]:null);
 if(!account)return{needs_account:true,accounts:accounts.map(a=>({id:a.id,name:a.name,currency:a.currency_code}))};
 // Prove card-collection read access without creating a link or charging anyone.
 await manzaRequest(apiOrigin,key,"/payment_links?limit=1");
 const admin=createAdminClient(),current=await activeManza(scope);
 if(current&&(current.entity_id!==entity.id||current.mode!==mode||current.account_id!==account.id))throw new ManzaError("Déconnectez d’abord le compte Manza actuel avant de changer de compte ou d’environnement.",409);
 const existing=await admin.from("manza_connections").select("id,scope_key,owner_id,account_id").eq("entity_id",entity.id).eq("mode",mode).maybeSingle();
 if(existing.error)throw new ManzaError("Vérification du compte indisponible.",503);
 if(existing.data&&(existing.data.scope_key!==scope.key||existing.data.owner_id!==scope.ownerId||existing.data.account_id!==account.id))throw new ManzaError("Ce compte Manza est déjà associé à un autre espace ou compte de réception.",409);
 const patch={entity_name:entity.name.slice(0,200),account_name:String(account.name ?? "Compte MAD").slice(0,200),api_origin:apiOrigin,credentials_encrypted:protectManzaToken({api_key:key}),enabled:true,connected_at:new Date().toISOString(),lease_token:null,locked_until:null,notice:null};
 const saved=existing.data?await admin.from("manza_connections").update(patch).eq("id",existing.data.id).eq("scope_key",scope.key).select("id").single():await admin.from("manza_connections").insert({...patch,mode,scope_key:scope.key,owner_id:scope.ownerId,company_id:scope.companyId,dossier_id:scope.dossierId,entity_id:entity.id,account_id:account.id}).select("id").single();
 if(saved.error||!saved.data)throw new ManzaError("Le compte Manza n’a pas pu être enregistré.",409);
 try{await setupManzaWebhook(saved.data.id,origin);}catch{await admin.from("manza_connections").update({notice:"Le compte est connecté. Configurez les notifications pour recevoir les paiements automatiquement."}).eq("id",saved.data.id);}
 return{connected:true};
}
export async function manzaStatus(scope:ManzaScope){
 const row=await activeManza(scope);return{connected:!!row,mode:row?.mode,entity_name:row?.entity_name,account_name:row?.account_name,webhook_ready:!!row?.webhook_secret_encrypted,notice:row?.notice,live_available:!!process.env.MANZA_LIVE_BASE_URL};
}
export async function disconnectManza(scope:ManzaScope){
 const row=await activeManza(scope);if(!row)return;
 const saved=await createAdminClient().from("manza_connections").update({enabled:false,credentials_encrypted:null,webhook_secret_encrypted:null,lease_token:null,locked_until:null}).eq("id",row.id).eq("scope_key",scope.key);
 if(saved.error)throw new ManzaError("La déconnexion n’a pas pu être enregistrée.",503);
 if(row.webhook_id)try{await manzaRequest(row.api_origin,credentials(row),`/webhook_endpoints/${encodeURIComponent(row.webhook_id)}/disable`,{});}catch{/* Local credentials are already removed. */}
}
async function collectionPermission(scope:ManzaScope,record=false){
 const ctx={userId:scope.actorId,companyId:scope.companyId,dossierId:scope.dossierId,scope:scope.dossierId?"comptable_pro" as const:"business" as const};
 if(!await can(ctx,"invoice",record?"read":"send")||record&&!await can(ctx,"accounting","create"))throw new ManzaError("Vous n’avez pas la permission d’effectuer cette opération sur les règlements.",403);
}
async function invoiceBalance(scope:ManzaScope,invoiceId:string){
 const result=await getCustomerReceivables(scope.dossierId);
 if(!("invoices" in result))throw new ManzaError(result.message,result.status==="forbidden"?403:503);
 const invoice=result.invoices.find(i=>i.id===invoiceId);
 if(!invoice)throw new ManzaError("Facture émise introuvable dans cet espace.",404);
 if((invoice.currency ?? "MAD")!=="MAD")throw new ManzaError("Les liens Manza de cette version nécessitent une facture en MAD.");
 return invoice;
}
const publicLink=(row:any)=>({id:row.id,invoice_id:row.invoice_id,invoice_number:row.invoice_number,amount:Number(row.amount),reference:row.reference,url:row.url,state:row.state,paid_at:row.paid_at,settled_at:row.settled_at,checked_at:row.checked_at,recorded_payment_id:row.recorded_payment_id});
async function latestLink(connectionId:string,invoiceId:string){
 const result=await createAdminClient().from("manza_invoice_links").select("*").eq("connection_id",connectionId).eq("invoice_id",invoiceId).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(1).maybeSingle();
 if(result.error)throw new ManzaError("Les liens Manza sont indisponibles.",503);return result.data;
}
export async function getManzaInvoice(scope:ManzaScope,invoiceId:string){
 const invoice=await invoiceBalance(scope,invoiceId),connection=await activeManza(scope);
 const link=connection?await latestLink(connection.id,invoiceId):null;
 const balanceChanged=link&&!link.recorded_payment_id&&manzaCents(link.amount)!==manzaCents(invoice.remaining);
 return{connected:!!connection,mode:connection?.mode,remaining:invoice.remaining,link:link?{...publicLink({...link,url:balanceChanged&&link.state==="active"?null:link.url}),balance_changed:!!balanceChanged}:null,settings_url:integrationsPath(scope.dossierId)};
}
async function refreshLink(row:any,connection:any,key:string,lease:string){
 let raw:any;
 if(row.provider_link_id){const response=await manzaRequest(connection.api_origin,key,`/payment_links/${encodeURIComponent(row.provider_link_id)}`);raw=response.data ?? response;}
 else{
  const links=await manzaList(connection.api_origin,key,"/payment_links");const matches=links.filter(l=>l.payment_reference===row.reference);
  if(matches.length!==1)throw new ManzaError("La création du lien reste à vérifier dans Manza. Aucun second lien n’a été créé.",409);
  raw=matches[0];
 }
 const normalized=normalizeManzaLink(raw,{reference:row.reference,amount:Number(row.amount),account_id:connection.account_id,api_origin:connection.api_origin});
 if(row.provider_link_id&&row.provider_link_id!==normalized.provider_link_id)throw new ManzaError("Lien Manza incorrect.",502);
 const saved=await createAdminClient().rpc("manza_update_link",{p_link:row.id,p_lease:lease,p_data:normalized});
 if(saved.error)throw new ManzaError("Le résultat Manza reste à vérifier. Reprenez ce même lien.",503,true);
 const latest=await createAdminClient().from("manza_invoice_links").select("*").eq("id",row.id).maybeSingle();
 if(latest.error||!latest.data)throw new ManzaError("Le statut enregistré doit être vérifié.",503);
 return latest.data;
}
export async function createManzaInvoiceLink(scope:ManzaScope,invoiceId:string,requiredMode?:ManzaMode){
 await collectionPermission(scope);const invoice=await invoiceBalance(scope,invoiceId),connection=await activeManza(scope);
 if(!connection)throw new ManzaError(`Connectez votre compte Manza dans ${scope.dossierId ? "Paramètres" : "Accueil"} → Intégrations.`,409);
 if(invoice.remaining<=0)throw new ManzaError("Cette facture n’a plus de solde à encaisser.",409);
 return withManzaLease(connection.id,async(row,key,lease)=>{
  if(requiredMode&&row.mode!==requiredMode)throw new ManzaError("Le mode du compte Manza a changé.",409);
  let existing=await latestLink(row.id,invoiceId);
  if(existing&&["creating","unknown","active","clearing","settled"].includes(existing.state)){
   existing=await refreshLink(existing,row,key,lease);
   if(["active","clearing","settled"].includes(existing.state)){
    if(existing.state==="active"&&manzaCents(existing.amount)!==manzaCents(invoice.remaining))throw new ManzaError("Le solde a changé. Annulez l’ancien lien avant d’en créer un nouveau.",409);
    return{...publicLink(existing),mode:row.mode};
   }
  }
  const id=randomUUID(),reference=`MOHASIB-${id}`;
  const inserted=await createAdminClient().from("manza_invoice_links").insert({id,connection_id:row.id,invoice_id:invoiceId,invoice_number:invoice.invoice_number,amount:invoice.remaining,reference,state:"creating"}).select("*").single();
  if(inserted.error||!inserted.data)throw new ManzaError("Un lien existe déjà ou sa préparation est indisponible. Vérifiez le lien existant.",409);
  let raw:any;
  try{const response=await manzaRequest(row.api_origin,key,"/payment_links",{account_id:row.account_id,amount:invoice.remaining.toFixed(2),payment_reference:reference,description:`Facture ${invoice.invoice_number}`,link_type:"single"});raw=response.data ?? response;}
  catch(error){await createAdminClient().from("manza_invoice_links").update({state:error instanceof ManzaError&&!error.uncertain?"failed":"unknown"}).eq("id",id);throw error;}
  const normalized=normalizeManzaLink(raw,{reference,amount:invoice.remaining,account_id:row.account_id,api_origin:row.api_origin});
  const saved=await createAdminClient().rpc("manza_update_link",{p_link:id,p_lease:lease,p_data:normalized});
  if(saved.error)throw new ManzaError("Le lien a pu être créé dans Manza. Vérifiez son statut pour le récupérer sans doublon.",503,true);
  return{...publicLink({...inserted.data,...normalized}),mode:row.mode};
 });
}
export async function actOnManzaInvoice(scope:ManzaScope,invoiceId:string,operation:string){
 if(!["refresh","cancel","record"].includes(operation))throw new ManzaError("Action Manza inconnue.");
 if(operation!=="refresh")await collectionPermission(scope,operation==="record");
 const invoice=await invoiceBalance(scope,invoiceId);const connection=await activeManza(scope);
 if(!connection)throw new ManzaError("Connectez votre compte Manza.",409);
 const original=await latestLink(connection.id,invoiceId);if(!original)throw new ManzaError("Aucun lien Manza n’est associé à cette facture.",404);
 return withManzaLease(connection.id,async(row,key,lease)=>{
  let link=await refreshLink(original,row,key,lease);
  if(operation==="cancel"){
   if(link.state!=="active")throw new ManzaError("Seul un lien actif non payé peut être annulé.",409);
   await manzaRequest(row.api_origin,key,`/payment_links/${encodeURIComponent(link.provider_link_id)}/cancel`,{});link=await refreshLink(link,row,key,lease);
  }
  if(operation==="record"){
   if(row.mode!=="live")throw new ManzaError("Un paiement de test ne peut pas être enregistré dans votre comptabilité.",409);
   if(link.state!=="settled")throw new ManzaError("Attendez la confirmation du règlement par Manza avant de l’enregistrer.",409);
   const result=await createAdminClient().rpc("confirm_manza_invoice_payment",{p_link:link.id,p_actor:scope.actorId,p_owner:scope.ownerId,p_company:scope.companyId,p_dossier:scope.dossierId});
   if(result.error)throw new ManzaError("Le règlement n’a pas été ajouté : vérifiez le solde, les règlements déjà saisis et la période comptable. Une confirmation précédente reste récupérable sans doublon.",409);
   await Promise.allSettled([logAudit({userId:scope.actorId,companyId:scope.companyId,dossierId:scope.dossierId,action:"CREATE",entityType:"invoice_payment",entityId:result.data.payment_id,entityLabel:link.invoice_number,newValues:{source:"manza",link_id:link.id,...result.data}})]);
   link={...link,recorded_payment_id:result.data.payment_id};
  }
  const balanceChanged=!link.recorded_payment_id&&manzaCents(link.amount)!==manzaCents(invoice.remaining);
  return{...publicLink({...link,url:balanceChanged&&link.state==="active"?null:link.url}),balance_changed:balanceChanged,mode:row.mode};
 });
}
export async function enqueueManzaEvent(connectionId:string,eventId:string,raw:string,event:any){
 if(!/^[A-Za-z0-9_-]{1,150}$/.test(eventId)||!event||!["payment_link.paid","payment_link.payment_settled","test.ping"].includes(event.event))return null;
 if(event.event==="test.ping")return null;
 const providerId=event.data?.payment_link?.id;if(typeof providerId!=="string"||!/^[A-Za-z0-9_-]{1,100}$/.test(providerId))throw new ManzaError("Notification invalide.");
 const admin=createAdminClient(),hash=createHash("sha256").update(raw).digest("hex");
 const prior=await admin.from("manza_webhook_events").select("body_hash,completed_at").eq("connection_id",connectionId).eq("event_id",eventId).maybeSingle();
 if(prior.error)throw new ManzaError("Notifications indisponibles.",503);
 if(prior.data){if(prior.data.body_hash!==hash)throw new ManzaError("Notification incohérente.",400);return prior.data.completed_at?null:{connectionId,eventId};}
 const saved=await admin.from("manza_webhook_events").upsert({connection_id:connectionId,event_id:eventId,provider_link_id:providerId,reference:typeof event.data.payment_link.payment_reference==="string"?event.data.payment_link.payment_reference.slice(0,100):null,body_hash:hash},{onConflict:"connection_id,event_id",ignoreDuplicates:true});
 if(saved.error)throw new ManzaError("Notification non enregistrée.",503);return{connectionId,eventId};
}
export async function processManzaEvent(connectionId:string,eventId:string){
 const admin=createAdminClient(),event=await admin.from("manza_webhook_events").select("*").eq("connection_id",connectionId).eq("event_id",eventId).maybeSingle();
 if(event.error)throw new ManzaError("Notification indisponible.",503);if(!event.data||event.data.completed_at)return;
 await admin.from("manza_webhook_events").update({last_attempt_at:new Date().toISOString()}).eq("connection_id",connectionId).eq("event_id",eventId);
 const connection=await admin.from("manza_connections").select("enabled").eq("id",connectionId).maybeSingle();if(connection.error)throw new ManzaError("Connexion indisponible.",503);
 if(connection.data?.enabled){
  let link=await admin.from("manza_invoice_links").select("*").eq("connection_id",connectionId).eq("provider_link_id",event.data.provider_link_id).maybeSingle();
  if(!link.error&&!link.data&&/^MOHASIB-[a-f0-9-]{36}$/i.test(event.data.reference ?? ""))link=await admin.from("manza_invoice_links").select("*").eq("connection_id",connectionId).eq("reference",event.data.reference).maybeSingle();
  if(link.error)throw new ManzaError("Lien indisponible.",503);
  if(link.data)await withManzaLease(connectionId,async(row,key,lease)=>{await refreshLink(link.data,row,key,lease);});
 }
 const done=await admin.from("manza_webhook_events").update({completed_at:new Date().toISOString()}).eq("connection_id",connectionId).eq("event_id",eventId);
 if(done.error)throw new ManzaError("Notification à reprendre.",503);
}

export async function pollManzaLink(id:string){
 const result=await createAdminClient().from("manza_invoice_links").select("*").eq("id",id).maybeSingle();
 if(result.error)throw new ManzaError("Lien indisponible.",503);if(!result.data)return;
 await withManzaLease(result.data.connection_id,async(row,key,lease)=>{await refreshLink(result.data,row,key,lease);});
}
