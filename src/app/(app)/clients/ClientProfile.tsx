"use client";

import DocumentStatusBadge from "@/components/DocumentStatusBadge";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowUpRight, FileText, Loader2, Pencil, Plus, Users } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { useAccountOwnerId } from "@/hooks/useAccountOwner";
import { createClient } from "@/lib/supabase/client";
import { translateError } from "@/lib/errors";
import type { CustomerReceivablesResult } from "@/lib/customer-receivables";
import type { Client, Invoice } from "@/types";
import ClientModal from "./ClientModal";

type Document = Pick<Invoice, "id" | "invoice_number" | "invoice_type" | "issue_date" | "due_date" | "total" | "currency" | "status">;
const kinds: Record<string, string> = { facture: "Facture", avoir_client: "Avoir", devis: "Devis", proforma: "Proforma" };
const money = (value: number, currency = "MAD") => `${value.toLocaleString("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
const date = (value?: string | null) => value ? new Date(value.slice(0, 10) + "T12:00:00").toLocaleDateString("fr-MA") : "—";
const panel = "rounded-xl border border-black/[0.08] bg-white p-5";

export default function ClientProfile({ clientId, dossierId: propDossierId }: { clientId: string; dossierId?: string }) {
  const ownerId = useAccountOwnerId();
  const searchParams = useSearchParams();
  const dossierId = propDossierId ?? searchParams.get("dossier_id");
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [client, setClient] = useState<Client | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [balances, setBalances] = useState<CustomerReceivablesResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const base = dossierId ? `/comptable-pro/dossiers/${dossierId}` : "";
  const listHref = `${base}/clients`;
  const invoiceHref = (id: string) => `${base}/factures/${id}`;
  const newHref = `${base}/factures/nouvelle?client_id=${encodeURIComponent(clientId)}`;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setBalances(null);
    try {
      let query = supabase.from("clients").select("*").eq("id", clientId);
      query = dossierId ? query.eq("dossier_id", dossierId) : query.eq("user_id", ownerId).is("dossier_id", null);
      const result = await query.maybeSingle();
      if (result.error) throw result.error;
      setClient(result.data);
      if (!result.data) { setDocuments([]); return; }
      const rows: Document[] = [];
      for (let offset = 0; ; offset += 500) {
        let invoices = supabase.from("invoices").select("id,invoice_number,invoice_type,issue_date,due_date,total,currency,status")
          .eq("client_id", clientId).order("issue_date", { ascending: false }).order("id").range(offset, offset + 499);
        invoices = dossierId ? invoices.eq("dossier_id", dossierId) : invoices.eq("user_id", ownerId).is("dossier_id", null);
        const result = await invoices;
        if (result.error) throw result.error;
        rows.push(...result.data as Document[]);
        if (result.data.length < 500) break;
      }
      setDocuments(rows);
      try {
        const response = await fetch(`/api/customer-receivables${dossierId ? `?dossier_id=${encodeURIComponent(dossierId)}` : ""}`);
        const result: CustomerReceivablesResult = await response.json();
        setBalances(result);
      } catch {
        setBalances({ status: "unavailable", message: "Les soldes sont indisponibles pour le moment." });
      }
    } catch (error) {
      setError(translateError(error));
    } finally { setLoading(false); }
  }, [clientId, dossierId, ownerId, supabase]);

  useEffect(() => { void load(); }, [load]);

  const receivables = balances && (balances.status === "ok" || balances.status === "empty") ? balances.invoices.filter(row => row.client_id === clientId) : null;
  const outstanding = receivables?.reduce((sum, row) => sum + row.remaining, 0);
  const overdue = receivables?.filter(row => row.overdue).reduce((sum, row) => sum + row.remaining, 0);
  const billed = documents.filter(row => (row.invoice_type ?? "facture") === "facture" && !["draft", "cancelled"].includes(row.status));
  const totals = new Map<string, number>();
  billed.forEach(row => totals.set(row.currency || "MAD", (totals.get(row.currency || "MAD") ?? 0) + Number(row.total)));
  const visible = documents.filter(row => (filter === "all" || (row.invoice_type ?? "facture") === filter) && row.invoice_number.toLowerCase().includes(search.trim().toLowerCase()));

  if (loading) return <div role="status" className="flex items-center justify-center gap-2 py-20 text-sm text-[#6B7280]"><Loader2 size={18} className="animate-spin" />Chargement du client…</div>;
  if (error) return <div role="alert" className={panel}><p>{error}</p><button className="btn btn-outline mt-4" onClick={() => void load()}>Réessayer</button><Link href={listHref} className="btn btn-outline ml-2">Retour aux clients</Link></div>;
  if (!client) return <div className={panel}><h1 className="text-lg font-medium">Client introuvable</h1><p className="mt-2 text-sm text-[#6B7280]">Ce client n’est plus disponible ou ne fait pas partie de cet espace.</p><Link href={listHref} className="btn btn-outline mt-4">Retour aux clients</Link></div>;

  return <>
    <Link href={listHref} className="mb-5 inline-flex items-center gap-2 text-xs text-[#6B7280] hover:text-gold"><ArrowLeft size={14} />Tous les clients</Link>
    <PageHeader title={client.name} subtitle={`Client depuis le ${date(client.created_at)}`} icon={<Users size={18} />} action={<>
      <button data-permission="invoice:create" onClick={() => setEditing(true)} className="btn btn-outline"><Pencil size={13} />Modifier</button>
      <Link data-permission="invoice:create" href={newHref} className="btn btn-gold"><Plus size={14} />Nouvelle facture</Link>
    </>} />
    <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[
        { label: "Total facturé TTC", value: totals.size ? [...totals].map(([currency, total]) => money(total, currency)).join(" · ") : "—", detail: "Hors brouillons, annulations et avoirs" },
        { label: "Factures", value: String(documents.filter(row => (row.invoice_type ?? "facture") === "facture").length), detail: `${documents.length} document(s) au total` },
        { label: "Reste à encaisser", value: outstanding === undefined ? "—" : money(outstanding), detail: "Factures finalisées en MAD" },
        { label: "Dont en retard", value: overdue === undefined ? "—" : money(overdue), detail: `${receivables?.filter(row => row.overdue).length ?? "—"} facture(s) échue(s)` },
      ].map(stat => <div key={stat.label} className={panel}><p className="text-xs text-[#6B7280]">{stat.label}</p><p className="mt-2 break-words text-lg font-semibold text-[#1A1A2E]">{stat.value}</p><p className="mt-1 text-[11px] text-[#9CA3AF]">{stat.detail}</p></div>)}
    </div>
    {balances && (balances.status === "forbidden" || balances.status === "unavailable") && <p role="status" className="mb-5 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{balances.message}</p>}
    {receivables && <p className="mb-5 text-[11px] text-[#6B7280]">Soldes en MAD après encaissements confirmés et avoirs liés, jusqu’à aujourd’hui.</p>}
    <div className="grid items-start gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
      <div className="space-y-4">
        <section className={panel}><h2 className="mb-4 text-sm font-semibold">Coordonnées</h2><dl className="space-y-4 text-xs">
          <div><dt className="text-[#9CA3AF]">Email</dt><dd className="mt-1 break-words">{client.email ? <a className="text-gold hover:underline" href={`mailto:${client.email}`}>{client.email}</a> : "Non renseigné"}</dd></div>
          <div><dt className="text-[#9CA3AF]">Téléphone</dt><dd className="mt-1">{client.phone ? <a className="text-gold hover:underline" href={`tel:${client.phone}`}>{client.phone}</a> : "Non renseigné"}</dd></div>
          <div><dt className="text-[#9CA3AF]">WhatsApp</dt><dd className="mt-1">{client.whatsapp || "Non renseigné"}</dd></div>
          <div><dt className="text-[#9CA3AF]">Adresse</dt><dd className="mt-1 whitespace-pre-line break-words">{[client.address, [client.postal_code, client.city].filter(Boolean).join(" "), client.country].filter(Boolean).join("\n") || "Non renseignée"}</dd></div>
        </dl></section>
        <section className={panel}><h2 className="mb-4 text-sm font-semibold">Informations fiscales</h2><dl className="space-y-3 text-xs">{[["ICE", client.ice], ["Identifiant fiscal", client.if_number], ["Registre de commerce", client.rc]].map(([label, value]) => <div key={label}><dt className="text-[#9CA3AF]">{label}</dt><dd className="mt-1 break-words font-mono">{value || "Non renseigné"}</dd></div>)}</dl></section>
        <section className={panel}><h2 className="mb-3 text-sm font-semibold">Notes client</h2><p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[#6B7280]">{client.notes || "Aucune note pour le moment. Ajoutez des informations utiles en modifiant ce client."}</p></section>
      </div>
      <section className={`${panel} min-w-0 !p-0`}>
        <div className="border-b border-black/[0.06] p-5"><h2 className="flex items-center gap-2 text-sm font-semibold"><FileText size={16} className="text-gold" />Historique des documents</h2>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row"><input aria-label="Rechercher un document" placeholder="Rechercher par numéro…" className="input min-w-0 flex-1" value={search} onChange={event => setSearch(event.target.value)} /><select aria-label="Type de document" className="input sm:!w-40" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">Tous les types</option>{Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        </div>
        {visible.length ? <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-xs"><thead className="bg-[#F8F9FA] text-[#6B7280]"><tr>{["Document", "Émission / échéance", "Montant TTC", "Statut", "Solde MAD"].map(label => <th key={label} className="px-5 py-3 font-medium">{label}</th>)}</tr></thead><tbody>{visible.map(row => {
          const balance = receivables?.find(item => item.id === row.id);
          return <tr key={row.id} className="border-t border-black/[0.06] hover:bg-[#FAFAFA]"><td className="px-5 py-4"><Link href={invoiceHref(row.id)} className="inline-flex items-center gap-1 font-medium text-gold hover:underline">{row.invoice_number}<ArrowUpRight size={12} /></Link><p className="mt-1 text-[10px] text-[#9CA3AF]">{kinds[row.invoice_type ?? "facture"] ?? row.invoice_type}</p></td><td className="px-5 py-4">{date(row.issue_date)}<p className="mt-1 text-[10px] text-[#9CA3AF]">Éch. {date(row.due_date)}</p></td><td className="px-5 py-4 font-medium">{money(Number(row.total), row.currency || "MAD")}</td><td className="px-5 py-4"><DocumentStatusBadge status={row.status} documentType={row.invoice_type} /></td><td className={`px-5 py-4 ${balance?.overdue ? "text-red-600" : "text-[#6B7280]"}`}>{balance ? money(balance.remaining) : "—"}</td></tr>;
        })}</tbody></table></div> : <div className="px-5 py-16 text-center"><FileText size={28} className="mx-auto mb-3 text-[#C9CDD3]" /><p className="text-sm text-[#6B7280]">{documents.length ? "Aucun document ne correspond à votre recherche." : "Ce client n’a pas encore de document."}</p>{!documents.length && <Link data-permission="invoice:create" href={newHref} className="btn btn-gold mt-4">Créer une première facture</Link>}</div>}
      </section>
    </div>
    <ClientModal userId={client.user_id} dossierId={dossierId} client={client} open={editing} onClose={() => setEditing(false)} onSaved={() => void load()} onDeleted={() => router.push(listHref)} />
  </>;
}
