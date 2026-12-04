"use client";
import { usePilotTaxPolicy } from "@/hooks/usePilotTaxPolicy";

import { useWorkspaceState, useWorkspaceDraft } from "@/hooks/useWorkspaceState";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { VStack } from "@astryxdesign/core/VStack";
import { createClient } from "@/lib/supabase/client";
import toast from "react-hot-toast";
import { translateError } from "@/lib/errors";
import { getAvailableInvoiceDocumentNumber, getNextInvoiceDocumentNumber } from "@/lib/document-numbers";
import { Check, Trash2, Plus, Loader2, Send, Mail, Download, Save, LayoutTemplate, PartyPopper, XCircle, Lightbulb } from "lucide-react";
import type { Client } from "@/types";
import AddClientModal from "@/app/(app)/clients/AddClientModal";
import { computeInvoiceDiscount, DISCOUNT_LABELS, type DiscountMode, type DiscountType } from "@/lib/invoice-discounts";
import { calculateAgentDueDate, isIsoDate } from "@/lib/chat-agent";
import { receivablesToday } from "@/lib/customer-receivables";
import { finalizeDraftInvoice } from "@/lib/invoice-booking-client";
import { INVOICE_VAT_TREATMENT_OPTIONS, type InvoiceVatTreatment } from "@/lib/invoice-vat-treatment";

interface LineItem {
  desc: string;
  qty: number;
  pu: number;
  tva: number;
}

interface CatalogItem {
  id: string;
  name: string;
  description: string | null;
  unit_price: number | string;
  tva_rate: number | string;
  is_active: boolean;
}

interface InvoiceTemplate {
  id: string;
  name: string;
  client_id: string | null;
  items: LineItem[];
}

interface Props {
  clients: Pick<Client, "id" | "name" | "email" | "invoice_payment_delay">[];
  nextNumber: string;
  userId: string;
  numberingPrefix: string;
  paymentDelay: string | null;
  paymentMethod: string | null;
  requestedClientId: string | null;
  dossierId?: string;
  backHref: string;
  onClose: () => void;
  onSaved: () => void;
  saving: boolean;
  setSaving: (saving: boolean) => void;
}

const TVA_RATES = [0, 7, 10, 14, 20];

function emptyLine(): LineItem {
  return { desc: "", qty: 1, pu: 0, tva: 20 };
}

function fmt(n: number) { return n.toLocaleString("fr-MA", { minimumFractionDigits: 2 }) + " MAD"; }

export default function NewInvoiceForm({ clients, nextNumber, userId, dossierId, backHref, numberingPrefix, paymentDelay, paymentMethod, requestedClientId, onClose, onSaved, saving, setSaving }: Props) {
  const router = useRouter();
  const supabase = createClient();
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; number: string } | null>(null);
  const [waState, setWaState] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [emailState, setEmailState] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [pdfState, setPdfState] = useState<"idle" | "loading" | "error">("idle");
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [selectedCatalogItem, setSelectedCatalogItem] = useState("");
  const [templates, setTemplates] = useState<InvoiceTemplate[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [availableClients, setAvailableClients] = useState(clients);
  const [discountType, setDiscountType] = useWorkspaceState<DiscountType>("new-invoice.discountType", "none");
  const [discountMode, setDiscountMode] = useWorkspaceState<DiscountMode>("new-invoice.discountMode", "percent");
  const [discountValue, setDiscountValue] = useWorkspaceState("new-invoice.discountValue", 0);
  const [showDiscount, setShowDiscount] = useWorkspaceState("new-invoice.showDiscount", false);
  const [vatTreatment, setVatTreatment] = useWorkspaceState<InvoiceVatTreatment | "">("new-invoice.vatTreatment", "");

  function addDiscount() {
    setShowDiscount(true);
    if (discountType === "none") setDiscountType("remise_commerciale");
  }

  function removeDiscount() {
    setShowDiscount(false);
    setDiscountType("none");
    setDiscountMode("percent");
    setDiscountValue(0);
  }

  const today = receivablesToday();

  function defaultDueDate(issueDate: string, clientId: string) {
    const client = availableClients.find((entry) => entry.id === clientId);
    return isIsoDate(issueDate) ? calculateAgentDueDate(issueDate, client?.invoice_payment_delay ?? paymentDelay) : "";
  }

  const initialClient = clients.find((client) => client.id === requestedClientId)?.id ?? "";
  const [form, setForm] = useWorkspaceState("new-invoice.form", {
    num: nextNumber,
    client_id: initialClient,
    date: today,
    due: defaultDueDate(today, initialClient),
    dueOverridden: false,
    payment_method: paymentMethod || "Virement bancaire",
  });

  function changeClient(clientId: string) {
    setForm((current) => ({
      ...current,
      client_id: clientId,
      due: current.dueOverridden ? current.due : defaultDueDate(current.date, clientId),
    }));
  }

  function catalogQuery() {
    const query = supabase
      .from("invoice_items_catalog")
      .select("id, name, description, unit_price, tva_rate, is_active")
      .eq("user_id", userId)
      .eq("is_active", true)
      .order("name");
    return dossierId ? query.or(`dossier_id.is.null,dossier_id.eq.${dossierId}`) : query.is("dossier_id", null);
  }

  useEffect(() => {
    catalogQuery().then(({ data }) => setCatalogItems((data ?? []) as CatalogItem[]));
  }, [userId, dossierId]); // eslint-disable-line react-hooks/exhaustive-deps

  function loadTemplates() {
    let query = supabase
      .from("invoice_templates")
      .select("id, name, client_id, items")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });
    query = dossierId ? query.eq("dossier_id", dossierId) : query.is("dossier_id", null);
    query.then(({ data }) => setTemplates((data ?? []) as InvoiceTemplate[]));
  }

  useEffect(() => { loadTemplates(); }, [userId, dossierId]); // eslint-disable-line react-hooks/exhaustive-deps

  const [lines, setLines] = useWorkspaceState<LineItem[]>("new-invoice.lines", [emptyLine()]);

  function updateLine(i: number, field: keyof LineItem, val: string | number) {
    setLines((prev) => {
      const next = [...prev];
      next[i] = { ...next[i], [field]: field === "desc" ? val : Number(val) };
      return next;
    });
  }

  function addCatalogItem(itemId: string) {
    const item = catalogItems.find((catalogItem) => catalogItem.id === itemId);
    if (!item) return;
    const nextLine: LineItem = {
      desc: item.description || item.name,
      qty: 1,
      pu: Number(item.unit_price || 0),
      tva: Number(item.tva_rate || 0),
    };
    setLines((prev) => {
      const firstEmptyIndex = prev.findIndex((line) => !line.desc.trim() && Number(line.pu || 0) === 0);
      if (firstEmptyIndex >= 0) {
        const next = [...prev];
        next[firstEmptyIndex] = nextLine;
        return next;
      }
      return [...prev, nextLine];
    });
    setSelectedCatalogItem("");
  }

  async function saveLineAsCatalogItem(line: LineItem) {
    if (!line.desc.trim()) {
      toast.error("Description requise pour enregistrer l’article");
      return;
    }
    const { error } = await supabase.from("invoice_items_catalog").insert({
      user_id: userId,
      ...(dossierId ? { dossier_id: dossierId } : {}),
      name: line.desc.trim().slice(0, 90),
      description: line.desc.trim(),
      unit_price: Number(line.pu || 0),
      tva_rate: Number(line.tva || 0),
      unit: "unité",
      is_active: true,
    });
    if (error) toast.error(translateError(error));
    else {
      toast.success("Ligne enregistrée dans vos articles");
      const { data } = await catalogQuery();
      setCatalogItems((data ?? []) as CatalogItem[]);
    }
  }

  function applyTemplate(template: InvoiceTemplate) {
    changeClient(template.client_id ?? "");
    setLines(template.items.length > 0 ? template.items : [emptyLine()]);
    toast.success(`Modèle "${template.name}" appliqué`);
  }

  async function saveAsTemplate() {
    const name = templateName.trim();
    if (!name) {
      toast.error("Donnez un nom au modèle");
      return;
    }
    const hasContent = lines.some((line) => line.desc.trim() || Number(line.pu || 0) > 0);
    if (!hasContent) {
      toast.error("Ajoutez au moins une ligne avant d’enregistrer un modèle");
      return;
    }
    setSavingTemplate(true);
    const { error } = await supabase.from("invoice_templates").insert({
      user_id: userId,
      ...(dossierId ? { dossier_id: dossierId } : {}),
      name,
      client_id: form.client_id || null,
      items: lines,
    });
    setSavingTemplate(false);
    if (error) {
      toast.error(translateError(error));
    } else {
      toast.success("Modèle enregistré");
      setTemplateName("");
      loadTemplates();
    }
  }

  async function deleteTemplate(id: string) {
    const { error } = await supabase.from("invoice_templates").delete().eq("id", id);
    if (error) toast.error(translateError(error));
    else {
      setTemplates((prev) => prev.filter((t) => t.id !== id));
      toast.success("Modèle supprimé");
    }
  }

  const vatPolicy = usePilotTaxPolicy(userId, form.date);
  const vatRates = [...new Set([...(vatPolicy.rates.length ? [0, ...vatPolicy.rates] : TVA_RATES), ...lines.map(line => line.tva)])].sort((a, b) => a - b);
  const lineAmounts = lines.map((l) => ({ ht: l.qty * l.pu, tva: l.qty * l.pu * l.tva / 100 }));
  const totalHT = lineAmounts.reduce((s, l) => s + l.ht, 0);
  const grossTVA = lineAmounts.reduce((s, l) => s + l.tva, 0);
  const discountTotals = computeInvoiceDiscount({ grossSubtotal: totalHT, grossTax: grossTVA, type: discountType, mode: discountMode, value: discountValue,
    taxLines: lines.map(line => ({ ht: line.qty * line.pu, rate: line.tva })), rounding: vatPolicy.rounding });
  const totalTVA = discountTotals.taxAmount;
  const totalTTC = discountTotals.total;
  const hasZeroRatedLine = lines.some((line) => Number(line.tva) === 0);

  function isDuplicateInvoiceNumberError(err: any) {
    const text = `${err?.code ?? ""} ${err?.message ?? ""} ${err?.details ?? ""}`;
    return text.includes("23505") || text.includes("idx_invoices_number") || /duplicate key/i.test(text);
  }

  const markDraftSaved = useWorkspaceDraft("invoice", { form: { ...form, num: undefined }, lines, discountType, discountMode, discountValue, vatTreatment });

  async function save(status: "draft" | "sent") {
    if (totalHT <= 0) {
      setError("Le montant de la facture doit être supérieur à 0. Sélectionnez un article du catalogue ou ajoutez une ligne avec un prix.");
      return;
    }
    if (discountType !== "none" && (discountValue <= 0 || (discountMode === "percent" && discountValue > 100) || (discountMode === "amount" && discountValue > totalHT))) {
      setError("La réduction doit être supérieure à 0 et ne peut pas dépasser le total HT.");
      return;
    }
    if (status === "sent" && hasZeroRatedLine && !vatTreatment) {
      setError("Choisissez le traitement TVA applicable aux lignes à 0 % avant de finaliser la facture.");
      return;
    }

    setSaving(true);
    setError(null);

    const items = lines.map((l) => ({
      description: l.desc,
      quantity: l.qty,
      unit_price: l.pu,
      tva_rate: l.tva,
      amount: l.qty * l.pu,
    }));

    // Use weighted avg TVA rate for the record
    const avgTVA = totalHT > 0 ? (grossTVA / totalHT) * 100 : 20;

    let invoiceNumber = await getAvailableInvoiceDocumentNumber(supabase, {
      preferredNumber: form.num,
      prefix: numberingPrefix,
      userId,
      dossierId,
    });

    if (invoiceNumber !== form.num) {
      setForm((f) => ({ ...f, num: invoiceNumber }));
    }

    const insertInvoice = (number: string) => supabase
        .from("invoices")
        .insert({
          user_id: userId,
          ...(dossierId ? { dossier_id: dossierId } : {}),
          client_id: form.client_id || null,
          invoice_number: number,
          // Every invoice starts as an editable, non-accounting draft. Finalizing
          // atomically changes the status and creates the journal entry.
          status: "draft",
          issue_date: form.date,
          due_date: form.due || null,
          payment_method: form.payment_method.trim(),
          subtotal: discountTotals.grossSubtotal,
          tax_rate: Math.round(avgTVA * 100) / 100,
          tax_amount: totalTVA,
          ...(hasZeroRatedLine ? { vat_treatment: vatTreatment || null } : {}),
          total: totalTTC,
          discount_type: discountType === "none" ? null : discountType,
          discount_mode: discountType === "none" ? null : discountMode,
          discount_value: discountType === "none" ? 0 : discountValue,
          discount_amount: discountTotals.discountAmount,
          currency: "MAD",
          items,
        })
        .select("id, invoice_number")
        .single();

    let { data: row, error: err } = await insertInvoice(invoiceNumber);

    if (err && isDuplicateInvoiceNumberError(err)) {
      invoiceNumber = await getNextInvoiceDocumentNumber(supabase, {
        prefix: numberingPrefix,
        userId,
        dossierId,
      });
      setForm((f) => ({ ...f, num: invoiceNumber }));
      const retry = await insertInvoice(invoiceNumber);
      row = retry.data;
      err = retry.error;
    }

    if (err) { setSaving(false); setError(translateError(err)); }
    else {
      if (dossierId) {
        await supabase.from("dossiers").update({ derniere_ecriture: new Date().toISOString() }).eq("id", dossierId);
      }
      if (status === "sent") {
        try {
          await finalizeDraftInvoice(row.id, dossierId);
        } catch (bookingError) {
          setSaving(false);
          onSaved();
          setError(`${translateError(bookingError)} La facture a été conservée en brouillon.`);
          return;
        }
      }
      setSaving(false);
      markDraftSaved(true);
      onSaved();
      if (status === "draft") onClose();
      else { setCreated({ id: row.id, number: row.invoice_number }); }
    }
  }

  async function sendWhatsApp(invoiceId: string) {
    setWaState("loading");
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/pdf`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || `HTTP ${res.status}`);
      }
      const { whatsappUrl } = await res.json();
      window.open(whatsappUrl, "_blank");
      setWaState("success");
      toast.success("WhatsApp ouvert avec la facture");
      onClose();
    } catch (e: any) {
      setWaState("error");
      toast.error(translateError(e), { duration: 5000 });
      setTimeout(() => setWaState("idle"), 2500);
    }
  }

  async function sendEmail(invoiceId: string) {
    setEmailState("loading");
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/send-email`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.message || body?.error || `HTTP ${res.status}`);
      }
      setEmailState("success");
      toast.success("Facture envoyée par email");
      setTimeout(() => setEmailState("idle"), 2500);
    } catch (e: any) {
      setEmailState("error");
      toast.error(translateError(e), { duration: 5000 });
      setTimeout(() => setEmailState("idle"), 2500);
    }
  }

  async function downloadPDF(invoiceId: string) {
    setPdfState("loading");
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/pdf`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = disposition.match(/filename="?([^"]+)"?/);
      a.href = url;
      a.download = match ? match[1] : `${created?.number ?? "facture"}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      setPdfState("idle");
    } catch (e: any) {
      setPdfState("error");
      toast.error(translateError(e), { duration: 5000 });
      setTimeout(() => setPdfState("idle"), 2500);
    }
  }

  // Success screen shown after invoice is created
  if (created) {
    return (
      <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl p-8 flex flex-col items-center text-center gap-4">
        <PartyPopper size={36} className="text-gold" aria-hidden="true" />
        <div>
          <p className="text-[15px] font-semibold text-[#1A1A2E]">Facture créée !</p>
          <p className="text-[12.5px] text-[#6B7280] mt-0.5">
            Facture <span className="font-medium text-[#1A1A2E]">{created.number}</span> enregistrée avec succès.
          </p>
        </div>
        <p className="text-[12px] text-[#6B7280]">Partager ou télécharger la facture maintenant.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full max-w-2xl">
          <button
            onClick={() => sendWhatsApp(created.id)}
            disabled={waState === "loading" || waState === "success"}
            className={`btn justify-center flex items-center gap-1.5 ${
              waState === "success"
                ? "bg-[#059669] text-white border-[#059669]"
                : waState === "error"
                ? "bg-[#DC2626] text-white border-[#DC2626]"
                : "btn-gold"
            }`}
          >
            {waState === "loading" && <><Loader2 size={13} className="animate-spin" /> Préparation...</>}
            {waState === "success" && <><Check size={13} /> WhatsApp ouvert</>}
            {waState === "error" && <><XCircle size={13} /> Réessayer</>}
            {waState === "idle" && <><Send size={13} /> Envoyer par WhatsApp</>}
          </button>
          <button
            onClick={() => sendEmail(created.id)}
            disabled={emailState === "loading" || emailState === "success"}
            className={`btn justify-center flex items-center gap-1.5 ${
              emailState === "success"
                ? "bg-[#059669] text-white border-[#059669]"
                : emailState === "error"
                ? "bg-[#DC2626] text-white border-[#DC2626]"
                : "border border-[#0D1526] bg-[#0D1526] text-white hover:bg-[#1A2540]"
            }`}
          >
            {emailState === "loading" && <><Loader2 size={13} className="animate-spin" /> Envoi...</>}
            {emailState === "success" && <><Check size={13} /> Email envoyé</>}
            {emailState === "error" && <>Réessayer email</>}
            {emailState === "idle" && <><Mail size={13} /> Envoyer par email</>}
          </button>
          <button
            onClick={() => downloadPDF(created.id)}
            disabled={pdfState === "loading"}
            className={`btn justify-center flex items-center gap-1.5 ${
              pdfState === "error"
                ? "bg-[#DC2626] text-white border-[#DC2626]"
                : "border border-[#6B7280] bg-[#6B7280] text-white hover:bg-[#4B5563]"
            }`}
          >
            {pdfState === "loading" && <><Loader2 size={13} className="animate-spin" /> Téléchargement...</>}
            {pdfState === "error" && <>Réessayer PDF</>}
            {pdfState === "idle" && <><Download size={13} /> Télécharger la facture</>}
          </button>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full max-w-xs">
          <button
            onClick={() => router.push(`${backHref}/${created.id}`)}
            className="btn btn-outline flex-1 justify-center"
          >
            Voir la facture
          </button>
        </div>
        <button
          onClick={onClose}
          className="text-[11.5px] text-[#6B7280] hover:text-[#1A1A2E] underline"
        >
          Retour aux factures
        </button>
      </div>
    );
  }

  return (
    <VStack gap={4}>
    <aside className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl p-4">
      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.6px] pb-2 mb-3 border-b border-[rgba(0,0,0,0.08)]">
        <LayoutTemplate size={13} /> Modèles de facture
      </div>

      {templates.length === 0 ? (
        <p className="text-[11.5px] text-[#6B7280] mb-4">
          Aucun modèle enregistré. Créez une facture puis enregistrez-la comme modèle pour la réutiliser rapidement.
        </p>
      ) : (
        <div className="flex flex-col gap-2 mb-4">
          {templates.map((template) => {
            const clientName = clients.find((c) => c.id === template.client_id)?.name;
            return (
              <div
                key={template.id}
                className="group flex items-start gap-2 rounded-lg border border-[rgba(0,0,0,0.08)] p-2.5 hover:border-gold/[0.42] hover:bg-[#FFF7ED] transition-colors cursor-pointer"
                onClick={() => applyTemplate(template)}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-semibold text-[#1A1A2E] truncate">{template.name}</p>
                  <p className="text-[11px] text-[#6B7280] truncate">
                    {clientName ?? "Sans client"} · {template.items.length} ligne{template.items.length > 1 ? "s" : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); deleteTemplate(template.id); }}
                  className="flex-shrink-0 flex items-center justify-center w-6 h-6 rounded text-[#9CA3AF] opacity-0 group-hover:opacity-100 hover:bg-[#FEE2E2] hover:text-[#DC2626] transition-colors"
                  aria-label="Supprimer le modèle"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="pt-3 border-t border-[rgba(0,0,0,0.08)]">
        <label className="text-[11px] font-medium text-[#6B7280] block mb-1.5">Enregistrer la facture actuelle comme modèle</label>
        <div className="flex gap-1.5">
          <input
            className="input"
            placeholder="Nom du modèle..."
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
          />
          <button
            type="button"
            onClick={saveAsTemplate}
            disabled={savingTemplate}
            style={{ minHeight: "var(--control-height)" }}
            className="flex-shrink-0 flex items-center justify-center w-10 rounded-lg bg-[#0D1526] text-white hover:bg-[#1A2540] disabled:opacity-60 transition-colors"
            aria-label="Enregistrer comme modèle"
          >
            {savingTemplate ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          </button>
        </div>
      </div>
    </aside>

    <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl p-[18px]">
      <div className="alert-blue">
        <Lightbulb size={14} className="inline mr-1.5 -mt-0.5" />Les informations activées dans Apparence et les identifiants renseignés dans les paramètres de l&apos;entreprise apparaissent dans le PDF.
      </div>

      {/* Header fields */}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="col-span-full text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.6px] pb-2 border-b border-[rgba(0,0,0,0.08)]">
          Informations de la facture
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-medium text-[#6B7280]">N° Facture</label>
          <input className="input" value={form.num} onChange={(e) => setForm((f) => ({ ...f, num: e.target.value }))} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-medium text-[#6B7280]">Date</label>
          <input type="date" className="input" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value, due: f.dueOverridden ? f.due : defaultDueDate(e.target.value, f.client_id) }))} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-medium text-[#6B7280]">Client</label>
          <div className="flex items-center gap-2">
            <select className="input min-w-0 flex-1" value={form.client_id} onChange={(e) => changeClient(e.target.value)}>
              <option value="">Sélectionner un client...</option>
              {availableClients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <AddClientModal
              userId={userId}
              dossierId={dossierId}
              variant="outline"
              className="flex-shrink-0 whitespace-nowrap"
              onCreated={(client) => {
                setAvailableClients((current) => [...current, client].sort((a, b) => a.name.localeCompare(b.name, "fr")));
                changeClient(client.id);
              }}
            />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] font-medium text-[#6B7280]">Date d&apos;échéance</label>
          <input type="date" className="input" value={form.due} onChange={(e) => setForm((f) => ({ ...f, due: e.target.value, dueOverridden: true }))} />
        </div>
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <label className="text-[11px] font-medium text-[#6B7280]">Mode de paiement indiqué sur cette facture</label>
          <input className="input" value={form.payment_method} onChange={(e) => setForm((f) => ({ ...f, payment_method: e.target.value }))} placeholder="Virement bancaire" maxLength={120} />
        </div>
      </div>

      {/* Line items */}
      <div className="mt-4">
        {catalogItems.length > 0 && (
          <div className="mb-3 rounded-lg border border-gold/[0.18] bg-[#FFF7ED] p-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <label className="flex flex-1 flex-col gap-1.5">
                <span className="text-[11px] font-semibold text-gold">Ajouter un article enregistré</span>
                <select
                  className="input bg-white"
                  value={selectedCatalogItem}
                  onChange={(e) => {
                    const value = e.target.value;
                    setSelectedCatalogItem(value);
                    if (value) addCatalogItem(value);
                  }}
                >
                  <option value="">Sélectionner un article ou une prestation...</option>
                  {catalogItems.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.name} — {Number(item.unit_price || 0).toLocaleString("fr-MA", { minimumFractionDigits: 2 })} MAD HT · TVA {Number(item.tva_rate || 0)}%
                    </option>
                  ))}
                </select>
              </label>
              <p className="pb-2 text-[11px] font-medium text-gold">Ajout automatique après sélection.</p>
            </div>
          </div>
        )}

        <div className="mb-1.5 hidden grid-cols-6 gap-1.5 sm:grid">
          {["Description", "Qté", "P.U. HT", "TVA %", ""].map((h) => (
            <span key={h} className="text-xs font-semibold uppercase text-astryx-secondary first:col-span-2">{h}</span>
          ))}
        </div>

        {lines.map((line, i) => (
          <div key={i} className="mb-2">
            <div className="grid grid-cols-4 items-center gap-1.5 sm:grid-cols-6">
              <input className="input col-span-full min-w-0 sm:col-span-2" aria-label="Description" placeholder="Description de la prestation..." value={line.desc}
                onChange={(e) => updateLine(i, "desc", e.target.value)} />
              <input type="number" min={1} className="input min-w-0 text-right" aria-label="Quantité" value={line.qty}
                onChange={(e) => updateLine(i, "qty", e.target.value)} />
              <input type="number" min={0} step={0.01} className="input min-w-0 text-right" aria-label="Prix unitaire HT" placeholder="0" value={line.pu || ""}
                onChange={(e) => updateLine(i, "pu", e.target.value)} />
              <select className="input min-w-0" aria-label="TVA" value={line.tva} onChange={(e) => updateLine(i, "tva", e.target.value)}>
                {vatRates.map((r) => <option key={r} value={r}>{r}%</option>)}
              </select>
              <button type="button" onClick={() => lines.length > 1 && setLines((p) => p.filter((_, j) => j !== i))}
                className="flex items-center justify-center w-7 h-7 rounded bg-[#FEE2E2] text-[#DC2626] hover:bg-[#FCA5A5] transition-colors disabled:opacity-40"
                disabled={lines.length === 1}>
                <Trash2 size={12} />
              </button>
            </div>
            {(line.desc.trim() || Number(line.pu || 0) > 0) && (
              <button
                type="button"
                onClick={() => saveLineAsCatalogItem(line)}
                className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-gold hover:text-gold"
              >
                <Save size={11} /> Enregistrer cette ligne comme article
              </button>
            )}
          </div>
        ))}

        <button type="button" onClick={() => setLines((p) => [...p, emptyLine()])}
          className="text-[11.5px] text-[#6B7280] hover:text-gold bg-none border-none cursor-pointer mt-1 flex items-center gap-1">
          <Plus size={13} /> Ajouter une ligne
        </button>
      </div>

      {hasZeroRatedLine && (
        <div className="mt-3 rounded-xl border border-[#F59E0B]/25 bg-[#FFFBEB] p-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-[#92400E]">Traitement TVA des lignes à 0 % *</span>
            <select className="input bg-white" value={vatTreatment} onChange={(event) => setVatTreatment(event.target.value as InvoiceVatTreatment | "")}>
              <option value="">Sélectionner le motif fiscal…</option>
              {INVOICE_VAT_TREATMENT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <span className="text-[10.5px] text-[#92400E]">Ce choix détermine la rubrique de chiffre d&apos;affaires dans la déclaration TVA.</span>
          </label>
        </div>
      )}

      <div className="mt-3">
        {!showDiscount ? (
          <button type="button" aria-expanded="false" onClick={addDiscount} className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6B7280] hover:text-gold">
            <Plus size={12} /> Ajouter une réduction ou un escompte
          </button>
        ) : (
          <div className="rounded-xl border border-[rgba(0,0,0,0.08)] bg-[#FFFFFF] p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="text-[10.5px] font-semibold uppercase tracking-[0.6px] text-[#6B7280]">Réduction facultative</div>
              <button type="button" onClick={removeDiscount} className="text-[10.5px] font-medium text-[#9CA3AF] hover:text-[#DC2626]">Retirer</button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-[#6B7280]">Nature</span>
                <select className="input" value={discountType} onChange={event => setDiscountType(event.target.value as DiscountType)}>
                  {Object.entries(DISCOUNT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-[#6B7280]">Calcul</span>
                <select className="input" value={discountMode} disabled={discountType === "none"} onChange={event => setDiscountMode(event.target.value as DiscountMode)}>
                  <option value="percent">Pourcentage</option>
                  <option value="amount">Montant HT</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-[#6B7280]">{discountMode === "percent" ? "Taux (%)" : "Montant HT (MAD)"}</span>
                <input type="number" min="0" max={discountMode === "percent" ? 100 : undefined} step="0.01" className="input" disabled={discountType === "none"} value={discountType === "none" ? "" : discountValue || ""} onChange={event => setDiscountValue(Number(event.target.value))} placeholder="0" />
              </label>
            </div>
            {discountType === "escompte" && <p className="mt-2 text-[10.5px] text-[#7C3AED]">L’escompte sera comptabilisé séparément en charge financière.</p>}
          </div>
        )}
      </div>

      {/* Totals */}
      <div className="totals-box">
        <div className="total-row"><span>Total HT brut</span><span>{fmt(totalHT)}</span></div>
        {discountTotals.discountAmount > 0 && <div className="total-row text-[#7C3AED]"><span>{DISCOUNT_LABELS[discountType]}</span><span>− {fmt(discountTotals.discountAmount)}</span></div>}
        {discountTotals.discountAmount > 0 && <div className="total-row"><span>Net HT</span><span>{fmt(discountTotals.netSubtotal)}</span></div>}
        <div className="total-row"><span>TVA</span><span>{fmt(totalTVA)}</span></div>
        <div className="total-row grand"><span>Total TTC</span><span>{fmt(totalTTC)}</span></div>
      </div>

      {error && <p className="text-[12px] text-[#DC2626] bg-[#FEE2E2] rounded-lg px-3 py-2 mt-3">{error}</p>}

      {/* Actions */}
      <div className="flex gap-2 mt-4 flex-wrap">
        <button onClick={() => save("draft")} disabled={saving} className="btn border border-[#0D1526] bg-[#0D1526] text-white hover:bg-[#1A2540]">
          {saving ? "..." : "Enregistrer brouillon"}
        </button>
        <button onClick={() => save("sent")} disabled={saving} className="btn btn-gold">
          {saving ? "..." : "Créer et envoyer"}
        </button>
      </div>
    </div>
    </VStack>
  );
}
