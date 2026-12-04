import "server-only";
import { ManzaError } from "./manza";
export async function manzaRequest(origin:string,key:string,path:string,body?:Record<string,unknown>,method?:"PATCH"){
 if(!path.startsWith("/")||path.startsWith("//"))throw new ManzaError("Requête Manza invalide.");
 let response:Response;
 try{response=await fetch(`${origin}/api${path}`,{method:method ?? (body?"POST":"GET"),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000),headers:{Accept:"application/json",Authorization:`Bearer ${key}`,...(process.env.MANZA_API_VERSION?{"Manza-Version":process.env.MANZA_API_VERSION}:{}),...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});}
 catch{throw new ManzaError("Manza est momentanément injoignable. Vérifiez le résultat avant de réessayer une création.",503,!!body);}
 if(!response.ok)throw new ManzaError(response.status===401?"La clé Manza n’est plus autorisée.":response.status===403?"Vérifiez l’activation Manza et les permissions de votre clé.":response.status===429?"Manza limite les appels. Réessayez plus tard.":"Manza n’a pas pu terminer la demande.",response.status===401||response.status===403?response.status:503,response.status>=500||response.status===429);
 try{return await response.json();}catch{throw new ManzaError("Réponse Manza illisible. Vérifiez le résultat de l’opération.",502,!!body);}
}
export async function manzaList(origin:string,key:string,path:string,maxPages=5){
 const all:any[]=[];let cursor:string|null=null;
 for(let i=0;i<maxPages;i++){
  const data=await manzaRequest(origin,key,`${path}${path.includes("?")?"&":"?"}limit=100${cursor?`&cursor=${encodeURIComponent(cursor)}`:""}`);
  if(!Array.isArray(data.data)||typeof data.has_more!=="boolean"||data.data.length>100)throw new ManzaError("La liste Manza est incomplète.",502);
  all.push(...data.data);if(!data.has_more)return all;
  if(typeof data.next_cursor!=="string"||!data.next_cursor||data.next_cursor===cursor)throw new ManzaError("Pagination Manza invalide.",502);
  cursor=data.next_cursor;
 }
 throw new ManzaError("Cette liste Manza dépasse la vérification automatique. Vérifiez le tableau de bord Manza.",409);
}
