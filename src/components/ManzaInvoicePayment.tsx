"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import { Button } from "@astryxdesign/core/Button";
import {useRouter} from "next/navigation";
type Link={id:string;amount:number;url:string|null;state:string;paid_at:string|null;settled_at:string|null;recorded_payment_id:string|null;balance_changed?:boolean};
type Result={connected:boolean;mode?:string;remaining:number;link:Link|null;settings_url:string};
export default function ManzaInvoicePayment({invoiceId,dossierId,disabled=false,onSendWithLink}:{invoiceId:string;dossierId?:string|null;disabled?:boolean;onSendWithLink?:()=>Promise<void>}){
 const [data,setData]=useState<Result|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[copied,setCopied]=useState(false);const pending=useRef(false);const router=useRouter();
 const url=`/api/integrations/manza/invoice/${encodeURIComponent(invoiceId)}${dossierId?`?dossierId=${encodeURIComponent(dossierId)}`:""}`;
 const refresh=useCallback(async(signal?:AbortSignal)=>{const response=await fetch(url,{signal});const result=await response.json();if(!response.ok)throw new Error(result.error);setData(result);},[url]);
 useEffect(()=>{const controller=new AbortController();void refresh(controller.signal).catch(e=>{if(!controller.signal.aborted)setError(e.message);});const focus=()=>void refresh(controller.signal).catch(()=>{});window.addEventListener("focus",focus);return()=>{controller.abort();window.removeEventListener("focus",focus);};},[refresh]);
 async function run(operation:string){if(pending.current||disabled)return;pending.current=true;setBusy(true);setError("");try{const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({operation,dossierId})});const result=await response.json();if(!response.ok)throw new Error(result.error);await refresh();if(operation==="record")router.refresh();}catch(e){setError(e instanceof Error?e.message:"Le paiement doit être vérifié.");await refresh().catch(()=>{});}finally{pending.current=false;setBusy(false);}}
 const link=data?.link,locked=busy||disabled;
 const labels:Record<string,string>={creating:"Création à vérifier",unknown:"Résultat à vérifier",active:"Lien prêt",clearing:"Paiement accepté — règlement en attente",settled:"Règlement confirmé par Manza",cancelled:"Lien annulé",expired:"Lien expiré",failed:"Création non terminée"};
 return <div className="mt-3 rounded-lg bg-[#F8F7F3] p-3 text-xs" aria-label="Paiement Manza" aria-busy={busy}>
  <p className="font-semibold">Paiement par Manza{data?.mode==="sandbox"?" · TEST":""}</p>
  {error&&<p role="alert" className="mt-2 text-red-700">{error}</p>}
  {data&&!data.connected?<a className="mt-2 inline-block text-[#6B7280] underline" href={data.settings_url} target="_blank" rel="noreferrer">Connecter Manza pour proposer un paiement par carte</a>:data?.connected?<>
   {link&&<p className="mt-2 text-gray-600" role="status">{link.recorded_payment_id?"Règlement enregistré dans Mohasib":labels[link.state] || "Statut à vérifier"} · {link.amount.toLocaleString("fr-MA",{minimumFractionDigits:2})} MAD</p>}
   {link?.balance_changed&&!link.recorded_payment_id&&<p className="mt-2 text-amber-700">Le solde a changé. Vérifiez les règlements et avoirs déjà enregistrés ; annulez un lien encore actif avant de le remplacer.</p>}
   <div className="mt-3 flex flex-wrap gap-3">
    {(!link||["cancelled","expired","failed"].includes(link.state))&&data.remaining>0&&<button type="button" disabled={locked} className="font-medium underline disabled:opacity-50" onClick={()=>void run("create")}>{busy?"Préparation…":"Créer le lien de paiement"}</button>}
    {link?.url&&link.state==="active"&&!link.balance_changed&&<><a href={link.url} className="underline" target="_blank" rel="noopener noreferrer">Ouvrir le lien</a><button type="button" className="underline" onClick={()=>{if(!navigator.clipboard?.writeText){setError("La copie n’est pas disponible. Ouvrez le lien pour le partager.");return;}void navigator.clipboard.writeText(link.url!).then(()=>setCopied(true)).catch(()=>setError("La copie n’est pas disponible. Ouvrez le lien pour le partager."));}}>{copied?"Copié":"Copier le lien"}</button></>}
    {link&&!link.recorded_payment_id&&<button type="button" disabled={locked} className="text-gray-500 underline disabled:opacity-50" onClick={()=>void run("refresh")}>Vérifier le statut</button>}
    {link?.state==="active"&&<button type="button" disabled={locked} className="text-gray-500 underline disabled:opacity-50" onClick={()=>void run("cancel")}>Annuler le lien</button>}
    {link?.state==="settled"&&!link.recorded_payment_id&&!link.balance_changed&&data.mode==="live"&&<button type="button" disabled={locked} className="rounded bg-[#303644] px-3 py-2 text-white disabled:opacity-50" onClick={()=>void run("record")}>Confirmer le règlement dans Mohasib</button>}
   </div>
   {onSendWithLink && data.mode === "live" && data.remaining > 0 &&
     !link?.balance_changed && !["clearing", "settled"].includes(link?.state ?? "") && (
     <Button label="Envoyer par email avec un lien Manza" size="sm" isDisabled={locked}
       onClick={() => void onSendWithLink().finally(() => refresh().catch(() => {}))} />
   )}
   {link?.state==="settled"&&!link.recorded_payment_id&&<p className="mt-2 text-gray-500">{data.mode==="sandbox"?"Paiement de test : aucun règlement comptable ne sera enregistré.":"La confirmation enregistre le règlement client brut. Les frais Manza et le rapprochement bancaire restent distincts."}</p>}
  </>:!error&&<p className="mt-2 text-gray-500">Chargement…</p>}
 </div>;
}
