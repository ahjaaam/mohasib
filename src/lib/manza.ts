import { createHmac,timingSafeEqual } from "node:crypto";
export class ManzaError extends Error { constructor(message:string,public status=400,public uncertain=false){super(message);} }
export type ManzaMode="sandbox"|"live";
export function manzaOrigin(mode:ManzaMode){
 const value=mode==="sandbox"?"https://ma.manza.dev":process.env.MANZA_LIVE_BASE_URL;
 if(!value) throw new ManzaError("L’accès Manza en production doit être configuré par Mohasib.",503);
 const url=new URL(value);
 if(url.protocol!=="https:"||url.username||url.password||url.port||url.search||url.hash||(url.pathname!=="/"&&url.pathname!=="")) throw new ManzaError("Configuration Manza invalide.",503);
 return url.origin;
}
export function manzaPaymentUrl(value:unknown,origin:string){
 if(typeof value!=="string") throw new ManzaError("Manza n’a pas retourné de lien vérifiable.",502,true);
 let url:URL;try{url=new URL(value);}catch{throw new ManzaError("Le lien retourné par Manza est invalide.",502,true);}
 const allowed=new Set([new URL(origin).hostname,...(process.env.MANZA_PAYMENT_HOSTS ?? "").split(",").map(s=>s.trim()).filter(Boolean)]);
 if(url.protocol!=="https:"||url.username||url.password||url.port||!allowed.has(url.hostname)) throw new ManzaError("Le domaine du lien Manza doit être vérifié dans la configuration de Mohasib.",502,true);
 return url.toString();
}
export function manzaCents(value:unknown){
 const n=typeof value==="number"||typeof value==="string"&&value.trim()?Number(value):NaN;
 if(!Number.isFinite(n)||n<0||n>999999999||Math.abs(n*100-Math.round(n*100))>.00001) throw new ManzaError("Montant Manza invalide.",502,true);
 return Math.round(n*100);
}
function timestamp(value:unknown){if(value==null)return null;if(typeof value!=="string"||!Number.isFinite(Date.parse(value)))throw new ManzaError("Date Manza invalide.",502,true);return new Date(value).toISOString();}
export function normalizeManzaLink(raw:any,expected:{reference:string;amount:number;account_id:string;api_origin:string}){
 if(!raw||typeof raw.id!=="string"||!/^[A-Za-z0-9_-]{1,100}$/.test(raw.id)||raw.link_type!=="single"||raw.currency_code!=="MAD"||raw.payment_reference!==expected.reference||raw.account?.id!==expected.account_id||manzaCents(raw.amount)!==manzaCents(expected.amount)||Number(raw.payments_count)>1) throw new ManzaError("Le lien Manza ne correspond pas à cette facture. Vérifiez-le avant de continuer.",502,true);
 const paidAt=timestamp(raw.paid_at),settledAt=timestamp(raw.settled_at);
 if((paidAt&&Number(raw.payments_count)!==1)||(paidAt&&settledAt&&Date.parse(settledAt)<Date.parse(paidAt)))throw new ManzaError("Les informations de règlement Manza sont incohérentes.",502,true);
 const state=settledAt&&raw.status==="paid"?"settled":paidAt||raw.status==="clearing"||raw.status==="paid"?"clearing":["active","cancelled","canceled","expired"].includes(raw.status)?raw.status==="canceled"?"cancelled":raw.status:"unknown";
 if(settledAt&&!paidAt) throw new ManzaError("Le paiement Manza doit être vérifié.",502,true);
 return {provider_link_id:raw.id,url:manzaPaymentUrl(raw.url,expected.api_origin),state,paid_at:paidAt,settled_at:settledAt,provider_updated_at:timestamp(raw.updated_at)};
}
export function verifyManzaSignature(raw:string,signature:string|null,timestampValue:string|null,secret:string,now=Date.now()){
 if(!secret||!signature||!/^[a-f0-9]{64}$/i.test(signature)||!timestampValue||!/^\d{10}$/.test(timestampValue)||Math.abs(now/1000-Number(timestampValue))>300)return false;
 const expected=createHmac("sha256",secret).update(`${timestampValue}.${raw}`).digest();return timingSafeEqual(expected,Buffer.from(signature,"hex"));
}
