"use client";

import DocumentStatusBadge from "@/components/DocumentStatusBadge";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Building2, FileText, Loader2, Pencil } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { useAccountOwnerId } from "@/hooks/useAccountOwner";
import { useWorkspaceDirty, useWorkspaceState } from "@/hooks/useWorkspaceState";
import { createClient } from "@/lib/supabase/client";
import { translateError } from "@/lib/errors";
import { visibleDocumentAreas } from "@/lib/document-area";
import { supplierSummaries, supplierDocumentBalance } from "@/lib/supplier-profiles";
import { receivablesToday } from "@/lib/customer-receivables";
import type { Receipt } from "@/types";

const panel = "rounded-xl border border-black/[0.08] bg-white p-5";
const coordinates = [
  ["supplier_ice", "ICE"], ["supplier_if", "Identifiant fiscal"],
  ["supplier_rib", "RIB"], ["supplier_iban", "IBAN"],
] as const;
type Coordinates = Record<(typeof coordinates)[number][0], string>;
const emptyCoordinates: Coordinates = { supplier_ice: "", supplier_if: "", supplier_rib: "", supplier_iban: "" };
const money = (value: number, currency: string) => `${value.toLocaleString("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
const date = (value?: string | null) => value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("fr-MA") : "—";

export default function SupplierProfile({ supplierId, dossierId }: { supplierId: string; dossierId?: string }) {
  const ownerId = useAccountOwnerId();
  const supabase = useMemo(() => createClient(), []);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useWorkspaceState("supplier-profile.editing", false);
  const [form, setForm] = useWorkspaceState<Coordinates>("supplier-profile.coordinates", emptyCoordinates);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const base = dossierId ? `/comptable-pro/dossiers/${dossierId}` : "";
  const purchasesHref = `${base}/achats`;
  const supplier = useMemo(() => supplierSummaries(receipts).find(item => item.receiptIds.includes(supplierId)), [receipts, supplierId]);
  const documentIds = useMemo(() => new Set(supplier?.receiptIds ?? []), [supplier]);
  const documents = receipts.filter(receipt => documentIds.has(receipt.id));
  const currentCoordinates: Coordinates = {
    supplier_ice: supplier?.ice ?? "", supplier_if: supplier?.fiscalId ?? "",
    supplier_rib: supplier?.rib ?? "", supplier_iban: supplier?.iban ?? "",
  };
  useWorkspaceDirty("supplier-profile-coordinates", editing && coordinates.some(([key]) => form[key] !== currentCoordinates[key]));

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const rows: Receipt[] = [];
      for (let offset = 0; ; offset += 500) {
        let query = supabase.from("receipts").select("*").in("document_area", visibleDocumentAreas("purchases"))
          .order("created_at", { ascending: false }).order("id").range(offset, offset + 499);
        query = dossierId ? query.eq("dossier_id", dossierId) : query.eq("user_id", ownerId).is("dossier_id", null);
        const { data, error } = await query;
        if (error) throw error;
        rows.push(...data as Receipt[]);
        if (data.length < 500) break;
      }
      setReceipts(rows);
    } catch (error) { setError(translateError(error)); }
    finally { setLoading(false); }
  }, [supabase, dossierId, ownerId]);

  useEffect(() => { void load(); }, [load]);

  async function saveCoordinates(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      const updated = Object.fromEntries(coordinates.map(([key]) => [key, form[key].trim() || null]));
      const results = await Promise.all(documents.map(receipt => {
        let query = supabase.from("receipts").update({ ocr_data: { ...receipt.ocr_data, ...updated } }).eq("id", receipt.id);
        query = dossierId ? query.eq("dossier_id", dossierId) : query.eq("user_id", ownerId).is("dossier_id", null);
        return query.select("id").single();
      }));
      if (results.some(result => result.error)) {
        setSaveError("Certaines coordonnées n’ont pas pu être enregistrées. Réessayez pour mettre à jour toutes les factures.");
        await load();
        return;
      }
      setEditing(false);
      await load();
    } catch (error) { setSaveError(translateError(error)); }
    finally { setSaving(false); }
  }

  const today = receivablesToday();
  const rows = documents.map(receipt => ({ receipt, ...supplierDocumentBalance(receipt, today) }));
  const totals = new Map<string, { purchases: number; outstanding: number; overdue: number; credits: number }>();
  for (const row of rows) {
    const amounts = totals.get(row.currency) ?? { purchases: 0, outstanding: 0, overdue: 0, credits: 0 };
    if (row.receipt.status === "matched") {
      if (row.receipt.ocr_data.document_type === "avoir") amounts.credits += row.total;
      else {
        amounts.purchases += row.total;
        amounts.outstanding += row.remaining ?? 0;
        if (row.overdue) amounts.overdue += row.remaining ?? 0;
      }
      totals.set(row.currency, amounts);
    }
  }
  const totalLabel = (key: "purchases" | "outstanding" | "overdue" | "credits") => totals.size
    ? [...totals].map(([currency, values]) => money(values[key], currency)).join(" · ") : "—";
  const visible = rows.filter(({ receipt, overdue, remaining }) => {
    if (filter === "pending" && receipt.status !== "pending") return false;
    if (filter === "overdue" && !overdue) return false;
    if (filter === "unpaid" && !(remaining !== null && remaining > 0)) return false;
    if (filter === "paid" && remaining !== 0) return false;
    if (filter === "credits" && receipt.ocr_data.document_type !== "avoir") return false;
    return [receipt.file_name, receipt.ocr_data.receipt_number, receipt.ocr_data.invoice_number, receipt.ocr_data.description]
      .filter(Boolean).join(" ").toLocaleLowerCase("fr").includes(search.trim().toLocaleLowerCase("fr"));
  }).sort((a, b) => (b.receipt.ocr_data.date ?? b.receipt.created_at).localeCompare(a.receipt.ocr_data.date ?? a.receipt.created_at));
  const listHref = `${purchasesHref}?tab=suppliers`;

  if (loading) return <div role="status" className="flex items-center justify-center gap-2 py-20 text-sm text-[#6B7280]"><Loader2 size={18} className="animate-spin" />Chargement du fournisseur…</div>;
  if (error) return <div role="alert" className={panel}><p>{error}</p><button onClick={() => void load()} className="btn btn-outline mt-4">Réessayer</button><Link href={purchasesHref} className="btn btn-outline ml-2">Retour aux achats</Link></div>;
  if (!supplier) return <div className={panel}><h1 className="text-lg font-medium">Fournisseur introuvable</h1><p className="mt-2 text-sm text-[#6B7280]">Ce fournisseur n’est plus disponible ou ne fait pas partie de cet espace.</p><Link href={purchasesHref} className="btn btn-outline mt-4">Retour aux achats</Link></div>;

  return <>
    <Link href={listHref} className="mb-5 inline-flex items-center gap-2 text-xs text-[#6B7280] hover:text-gold"><ArrowLeft size={14} />Tous les fournisseurs</Link>
    <PageHeader title={supplier.name} subtitle={`Dernier document le ${date(supplier.latestDate)} · ${documents.length} document(s)`} icon={<Building2 size={18} />} action={
      <button data-permission="document:create" className="btn btn-outline" onClick={() => { setForm(currentCoordinates); setSaveError(null); setEditing(true); }}><Pencil size={13} />Modifier les coordonnées</button>
    } />
    <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[
        ["Total achats TTC", totalLabel("purchases"), "Factures comptabilisées, hors avoirs"],
        ["À payer (hors avoirs)", totalLabel("outstanding"), "Après règlements enregistrés"],
        ["Dont en retard", totalLabel("overdue"), `${rows.filter(row => row.overdue).length} facture(s) échue(s)`],
        ["Avoirs TTC", totalLabel("credits"), "Avoirs comptabilisés, présentés séparément"],
      ].map(([label, value, detail]) => <div key={label} className={panel}><p className="text-xs text-[#6B7280]">{label}</p><p className="mt-2 break-words text-lg font-semibold text-[#1A1A2E]">{value}</p><p className="mt-1 text-[11px] text-[#9CA3AF]">{detail}</p></div>)}
    </div>
    <p className="mb-5 text-[11px] text-[#6B7280]">Les soldes reprennent les règlements enregistrés sur les factures comptabilisées. Les avoirs sont présentés séparément et ne sont pas déduits de ces soldes.</p>
    <div className="grid items-start gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
      <div className="space-y-4">
        <section className={panel}>
          <h2 className="mb-4 text-sm font-semibold">Informations fiscales et bancaires</h2>
          {editing ? <form onSubmit={saveCoordinates} className="space-y-3">
            {coordinates.map(([key, label]) => <div key={key}><label htmlFor={key} className="mb-1 block text-xs text-[#6B7280]">{label}</label><input id={key} className="input w-full" value={form[key]} onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))} /></div>)}
            <p className="text-[11px] text-[#9CA3AF]">Ces coordonnées seront mises à jour sur les {documents.length} document(s) liés à ce fournisseur.</p>
            {saveError && <p role="alert" className="text-xs text-red-600">{saveError}</p>}
            <div className="flex flex-wrap gap-2"><button data-permission="document:create" disabled={saving} type="submit" className="btn btn-gold">{saving ? "Enregistrement…" : "Enregistrer"}</button><button disabled={saving} type="button" className="btn btn-outline" onClick={() => setEditing(false)}>Annuler</button></div>
          </form> : <dl className="space-y-4 text-xs">{coordinates.map(([key, label]) => <div key={key}><dt className="text-[#9CA3AF]">{label}</dt><dd className="mt-1 break-words font-mono">{currentCoordinates[key] || "Non renseigné"}</dd></div>)}</dl>}
        </section>
        <section className={panel}><h2 className="mb-3 text-sm font-semibold">Activité du fournisseur</h2><dl className="space-y-3 text-xs">
          <div><dt className="text-[#9CA3AF]">Documents à vérifier</dt><dd className="mt-1">{documents.filter(receipt => receipt.status === "pending").length}</dd></div>
          <div><dt className="text-[#9CA3AF]">Factures comptabilisées</dt><dd className="mt-1">{rows.filter(row => row.remaining !== null).length}</dd></div>
          <div><dt className="text-[#9CA3AF]">Première facture reçue</dt><dd className="mt-1">{date(documents.map(receipt => receipt.created_at).sort()[0])}</dd></div>
        </dl></section>
      </div>
      <section className={`${panel} min-w-0 !p-0`}>
        <div className="border-b border-black/[0.06] p-5"><h2 className="flex items-center gap-2 text-sm font-semibold"><FileText size={16} className="text-gold" />Historique des achats et avoirs</h2>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row"><input type="search" aria-label="Rechercher un document fournisseur" placeholder="Numéro, description, fichier…" className="input min-w-0 flex-1" value={search} onChange={event => setSearch(event.target.value)} /><select aria-label="Filtrer les documents fournisseur" className="input sm:!w-44" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">Tous les documents</option><option value="pending">À vérifier</option><option value="unpaid">À payer</option><option value="overdue">En retard</option><option value="paid">Payées</option><option value="credits">Avoirs</option></select></div>
        </div>
        {visible.length ? <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-xs">
          <thead className="bg-[#F8F9FA] text-[#6B7280]"><tr>{["Document", "Émission / échéance", "Montant TTC", "Statut", "Reste à payer"].map(label => <th key={label} className="px-5 py-3 font-medium">{label}</th>)}</tr></thead>
          <tbody>{visible.map(({ receipt, total, remaining, overdue, currency }) => {
            const ocr = receipt.ocr_data;
            const credit = ocr.document_type === "avoir";
            const status = receipt.status === "pending" ? "pending" : credit ? "credited" : remaining === 0 ? "paid" : overdue ? "overdue" : Number(ocr.montant_paye ?? 0) > 0 ? "partiellement_payee" : "unpaid";
            return <tr key={receipt.id} className="border-t border-black/[0.06] hover:bg-[#FAFAFA]">
              <td className="max-w-[240px] px-5 py-4"><Link href={`${purchasesHref}?document_id=${encodeURIComponent(receipt.id)}`} className="inline-flex max-w-full items-center gap-1 font-medium text-gold hover:underline"><span className="truncate">{ocr.receipt_number || ocr.invoice_number || receipt.file_name || "Document"}</span><ArrowUpRight size={12} className="shrink-0" /></Link><p className="mt-1 truncate text-[10px] text-[#9CA3AF]">{credit ? "Avoir" : "Facture"}{ocr.description ? ` · ${ocr.description}` : ""}</p></td>
              <td className="px-5 py-4">{date(ocr.date)}<p className="mt-1 text-[10px] text-[#9CA3AF]">Éch. {date(ocr.due_date)}</p></td>
              <td className="px-5 py-4 font-medium">{money(total, currency)}</td>
              <td className="px-5 py-4"><DocumentStatusBadge status={status} label={status === "partiellement_payee" ? "Paiement partiel" : undefined} /></td>
              <td className={`px-5 py-4 ${overdue ? "text-red-600" : "text-[#6B7280]"}`}>{remaining === null ? "—" : money(remaining, currency)}</td>
            </tr>;
          })}</tbody>
        </table></div> : <div className="px-5 py-16 text-center text-sm text-[#6B7280]">Aucun document ne correspond à votre recherche.</div>}
      </section>
    </div>
  </>;
}
