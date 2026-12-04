"use client";
import { YouCanLogo } from "@/components/IntegrationLogos";
import { useCallback,useEffect,useRef,useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import IntegrationCard from "@/components/IntegrationCard";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
type Status = { configured:boolean;connected:boolean;store_name?:string;last_sync_at?:string;history_complete:boolean;webhook_ready:boolean;sync_page:number;orders_count:number;notice?:string };
type Order = { provider_order_id:string;reference:string;customer_name:string|null;ordered_at:string;total:number;currency:string;payment_status:string;shipping_status:string;payment_method:string|null;items:Array<{ name:string;quantity:number|null;unit_price:number|null }>;discount:{ type:string;value:string|number;amount:number|null }|null };
export default function YouCanIntegration({ dossierId }: { dossierId?: string }) {
  const params=useSearchParams(),selected=params.get("youcan_order") ?? "",connectedNow=params.get("success")==="youcan";
  const suffix=dossierId ? `&dossierId=${encodeURIComponent(dossierId)}` : "";
  const statusUrl=`/api/integrations/youcan?${suffix.slice(1)}`;
  const [status,setStatus]=useState<Status|null>(null),[orders,setOrders]=useState<Order[]>([]),[query,setQuery]=useState(selected),[error,setError]=useState("");
  const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[next,setNext]=useState<number|null>(null),[offset,setOffset]=useState(0);
  const [open, setOpen] = useState(false);
  const [dismissedOrder, setDismissedOrder] = useState("");
  const showDetails = open || Boolean(selected && selected !== dismissedOrder);
  const autoStarted=useRef(false),running=useRef(false),mounted=useRef(true);
  const read=useCallback(async(q:string,page=0,signal?:AbortSignal)=>{
    const response=await fetch(`/api/integrations/youcan?action=orders${suffix}&q=${encodeURIComponent(q)}&offset=${page}`,{ signal });
    const data=await response.json(); if(!response.ok) throw new Error(data.error || "Les commandes ne peuvent pas être chargées.");
    if(mounted.current) { setOrders(data.orders ?? []);setNext(data.next_offset ?? null);setOffset(page); }
  },[suffix]);
  const refresh=useCallback(async(signal?:AbortSignal)=>{
    const response=await fetch(statusUrl,{ signal }); const data=await response.json();
    if(!response.ok) throw new Error(data.error || "La connexion YouCan ne peut pas être chargée.");
    if(mounted.current) setStatus(data); return data as Status;
  },[statusUrl]);
  const sync=useCallback(async()=>{
    if(running.current) return; running.current=true;setBusy(true);setError("");
    try {
      for(let i=0;i<20 && mounted.current;i++) {
        const response=await fetch("/api/integrations/youcan",{ method:"POST",headers:{ "Content-Type":"application/json" },body:JSON.stringify({ operation:"sync",dossierId }) });
        const result=await response.json();if(!response.ok) throw new Error(result.error || "La synchronisation doit être reprise.");
        await refresh(); if(result.complete) break;
      }
      await read(selected);
    } catch(e) { if(mounted.current) { setError(e instanceof Error ? e.message : "La synchronisation doit être reprise.");await refresh().catch(()=>{}); } }
    finally { running.current=false;if(mounted.current) setBusy(false); }
  },[dossierId,refresh,read,selected]);
  useEffect(()=>{
    mounted.current=true;autoStarted.current=false; const controller=new AbortController();setLoading(true);
    void (async()=>{try { const data=await refresh(controller.signal);if(data.connected) await read(selected,0,controller.signal);setQuery(selected);setError(""); } catch(e) { if(!controller.signal.aborted) setError(e instanceof Error ? e.message : "Connexion indisponible."); } finally { if(!controller.signal.aborted) setLoading(false); }})();
    return()=>{mounted.current=false;controller.abort();};
  },[refresh,read,selected]);
  useEffect(()=>{ if(status?.connected && (!status.history_complete || status.sync_page>1 || connectedNow) && !loading && !autoStarted.current) {autoStarted.current=true;void sync();} },[status,loading,sync,connectedNow]);
  async function disconnect() {
    if(running.current) return;setBusy(true);setError("");
    try {const response=await fetch("/api/integrations/youcan",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({operation:"disconnect",dossierId})});const result=await response.json();if(!response.ok) throw new Error(result.error);setOrders([]);await refresh();}
    catch(e){setError(e instanceof Error ? e.message : "Déconnexion impossible.");}finally{setBusy(false);}
  }
  const money=(amount:number,currency:string)=>new Intl.NumberFormat("fr-MA",{style:"currency",currency}).format(amount);
  return (
    <>
      <IntegrationCard name="YouCan" icon={<YouCanLogo />}
        description="Retrouvez vos commandes, clients et statuts de vente dans Mohasib."
        state={status ? status.connected ? "connected" : status.configured ? "disconnected" : "unavailable" : loading ? "pending" : "unavailable"}>
        <VStack gap={2}>
          {status?.connected ? (
            <>
              {status.store_name && <Text type="supporting">{status.store_name}</Text>}
              <HStack>
                <Button size="sm" variant="secondary" label="Gérer les commandes" onClick={() => setOpen(true)} />
              </HStack>
            </>
          ) : status?.configured ? (
            <HStack>
              <Button size="sm" variant="primary" label="Connecter YouCan"
                href={`/api/integrations/youcan/connect${dossierId ? `?dossierId=${encodeURIComponent(dossierId)}` : ""}`} />
            </HStack>
          ) : status && (
            <Text as="p" type="supporting">La connexion YouCan sera disponible après sa configuration par Mohasib.</Text>
          )}
          {error && (!showDetails || !status?.connected) && <Text as="p" type="supporting" role="alert">{error}</Text>}
        </VStack>
      </IntegrationCard>
      {showDetails && status?.connected && (
        <WorkspaceFormDrawer title="Commandes YouCan" open={showDetails} saving={false} onClose={() => {
          setOpen(false);
          setDismissedOrder(selected);
        }}>
          <VStack gap={4} padding={4}>
            {error && <Text as="p" role="alert">{error}</Text>}
            <Text type="supporting">
              {status.orders_count} commande(s) importée(s) · Dernière synchronisation complète : {status.last_sync_at
                ? new Date(status.last_sync_at).toLocaleString("fr-MA", { timeZone: "Africa/Casablanca" }) : "En attente"}
            </Text>
            {(!status.history_complete || status.sync_page > 1) && (
              <Text as="p" type="supporting" role="status">
                {status.history_complete
                  ? "La mise à jour des commandes est en cours. Certains statuts peuvent encore dater de la dernière synchronisation complète."
                  : "L’historique est en cours d’import. Les résultats restent partiels jusqu’à la fin."}
              </Text>
            )}
            {!status.webhook_ready && <Text type="supporting">Les mises à jour automatiques YouCan ne sont pas encore activées. Une synchronisation reste disponible.</Text>}
            {status.notice && <Text type="supporting">{status.notice}</Text>}
            <HStack gap={2} wrap="wrap">
              <Button size="sm" variant="primary" isDisabled={busy}
                label={busy ? "Opération en cours…" : status.history_complete ? "Synchroniser" : "Continuer l’import"}
                onClick={() => void sync()} />
              <Button size="sm" variant="secondary" label="Déconnecter YouCan" isDisabled={busy} onClick={() => void disconnect()} />
            </HStack>
            <Text type="supporting">Le statut de paiement vient de YouCan. Les commandes importées restent distinctes des factures et encaissements enregistrés dans Mohasib.</Text>
            <form onSubmit={event => {
              event.preventDefault();
              setError("");
              void read(query).catch(error => setError(error.message));
            }}>
              <HStack gap={2} wrap="wrap" vAlign="center">
                <TextInput type="search" label="Rechercher une commande ou un client" isLabelHidden startIcon="search"
                  placeholder="Commande, client, email ou téléphone" value={query} onChange={setQuery}
                  containerClassName="w-full sm:max-w-sm" />
                <Button size="sm" variant="secondary" label="Rechercher" type="submit" />
              </HStack>
            </form>
            <VStack gap={2}>
              {orders.map(order => (
                <details key={order.provider_order_id} open={selected === order.provider_order_id || undefined}
                  className="rounded-lg border border-astryx-border p-3">
                  <summary className="cursor-pointer">
                    <Text weight="semibold">#{order.reference}</Text>{" · "}
                    <Text>{order.customer_name || "Client non renseigné"} · {money(order.total, order.currency)}</Text>
                    <Text as="p" type="supporting">Paiement : {order.payment_status} · Livraison : {order.shipping_status}</Text>
                  </summary>
                  <VStack gap={2} paddingBlockStart={2}>
                    <Text type="supporting">
                      Commande du {new Date(order.ordered_at).toLocaleDateString("fr-MA", { timeZone: "Africa/Casablanca" })} · {order.payment_method || "Mode de paiement non renseigné"}
                    </Text>
                    {order.items.map((line, index) => (
                      <Text key={index} type="supporting">{line.name} · {line.quantity ?? "—"} × {line.unit_price == null ? "—" : money(line.unit_price, order.currency)}</Text>
                    ))}
                    {order.discount && <Text type="supporting">Réduction YouCan : {order.discount.type} · valeur {order.discount.value}{order.discount.amount != null ? ` · montant ${money(order.discount.amount, order.currency)}` : ""}</Text>}
                  </VStack>
                </details>
              ))}
              {!orders.length && <Text type="supporting">Aucune commande importée ne correspond à cette recherche.</Text>}
            </VStack>
            <HStack gap={2} wrap="wrap">
              {offset > 0 && <Button size="sm" variant="secondary" label="Précédentes"
                onClick={() => void read(query, Math.max(0, offset - 20)).catch(error => setError(error.message))} />}
              {next !== null && <Button size="sm" variant="secondary" label="Suivantes"
                onClick={() => void read(query, next).catch(error => setError(error.message))} />}
            </HStack>
          </VStack>
        </WorkspaceFormDrawer>
      )}
    </>
  );
}
