"use client";

import DocumentStatusBadge from "@/components/DocumentStatusBadge";

import { useState, useMemo, useEffect, useRef } from "react";
import { VStack } from "@astryxdesign/core/VStack";
import { Grid } from "@astryxdesign/core/Grid";
import toast from "react-hot-toast";
import { useAccountOwnerId } from "@/hooks/useAccountOwner";
import { useGlobalPeriod } from "@/hooks/useGlobalPeriod";
import { createClient } from "@/lib/supabase/client";
import { TrendingUp, TrendingDown, AlertCircle, X, Loader2, Send, Mail, ChevronDown, ChevronUp, CheckCircle, Search, CalendarDays, MessageCircle } from "lucide-react";
import SortableTh, { compareValues, nextSort, type SortDirection } from "@/components/SortableTh";
import { paymentRequestIdFor, recordInvoicePayment, recordSupplierPayment } from "@/lib/invoice-payment-client";
import { receivablesToday, type CustomerReceivable, type CustomerReceivablesResult } from "@/lib/customer-receivables";

// ── Types ──────────────────────────────────────────────────────────────────────

type ClientInvoice = CustomerReceivable;
const EMPTY_CLIENT_INVOICES: ClientInvoice[] = [];

interface SupplierItem {
  id: string;
  file_name: string | null;
  status: string;
  created_at: string;
  ocr_data: {
    vendor_name?: string | null;
    vendor?: string | null;
    amount?: number | null;
    date?: string | null;
    due_date?: string | null;
    receipt_number?: string | null;
    is_supplier_invoice?: boolean | null;
    document_type?: string | null;
    montant_paye?: number | null;
    payment_status?: string | null;
  };
}

type SubTab = "all" | "partial" | "overdue" | "week" | "upcoming" | "paid";
type PaymentIntent = "full" | "partial";
type ClientPaymentSortKey = "number" | "client" | "issue" | "due" | "total" | "paid" | "balance" | "late" | "status";
type SupplierPaymentSortKey = "supplier" | "reference" | "received" | "due" | "total" | "paid" | "balance" | "late" | "status";

// ── Helpers ────────────────────────────────────────────────────────────────────

function fmt(n: number) {
  return n.toLocaleString("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " MAD";
}

function fmtDate(d: string | null) {
  if (!d) return "—";
  try {
    return new Date(d + "T00:00:00").toLocaleDateString("fr-MA", { day: "2-digit", month: "2-digit", year: "numeric" });
  } catch { return d; }
}

function daysFromNow(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const due = new Date(dateStr + "T00:00:00Z");
  const today = new Date(`${receivablesToday()}T00:00:00Z`);
  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

function formatPhone(raw: string): string {
  const c = raw.replace(/[\s\-().+]/g, "");
  if (c.startsWith("00212")) return "+212" + c.slice(5);
  if (c.startsWith("212")) return "+" + c;
  if (c.startsWith("0")) return "+212" + c.slice(1);
  return "+" + c;
}

function supplierName(item: SupplierItem) {
  return item.ocr_data.vendor_name ?? item.ocr_data.vendor ?? item.file_name ?? "Fournisseur";
}

function clientPaid(invoice: ClientInvoice) {
  return invoice.received;
}

function supplierTotal(item: SupplierItem) {
  return Math.abs(Number(item.ocr_data.amount ?? 0));
}

function supplierPaid(item: SupplierItem) {
  return Number(item.ocr_data.montant_paye ?? 0);
}

function isSupplierPaid(item: SupplierItem) {
  return item.ocr_data.payment_status === "paid" || item.status === "paid";
}

// ── DaysCell ───────────────────────────────────────────────────────────────────

function DaysCell({ dueDate, isPaid, settledLabel = "Payée" }: { dueDate: string | null; isPaid: boolean; settledLabel?: string }) {
  if (isPaid) return <span className="text-[#059669] font-medium text-[11.5px]">{settledLabel}</span>;
  const d = daysFromNow(dueDate);
  if (d === null) return <span className="text-[#9CA3AF] text-[11.5px]">—</span>;
  if (d > 7) return <span className="text-[#9CA3AF] text-[11.5px]">Dans {d}j</span>;
  if (d > 0) return <span className="text-[#D97706] font-semibold text-[11.5px]">Dans {d}j</span>;
  if (d === 0) return <span className="text-[#D97706] font-semibold text-[11.5px]">Aujourd&apos;hui</span>;
  return <span className="text-[#DC2626] font-bold text-[11.5px]">+{Math.abs(d)} jours</span>;
}

// ── StatusBadge ────────────────────────────────────────────────────────────────

function StatusBadge({ status, dueDate }: { status: string; dueDate: string | null }) {
  const days = daysFromNow(dueDate);
  const displayStatus = status === "paid" || status === "partiellement_payee"
    ? status
    : days !== null && days < 0 ? "overdue"
    : days !== null && days <= 7 ? "due_soon" : status;
  return <DocumentStatusBadge status={displayStatus} label={status === "partiellement_payee" ? "Partiel" : undefined} />;
}

function PaymentProgress({ paid, total, gray = false }: { paid: number; total: number; gray?: boolean }) {
  const percent = total > 0 ? Math.min(100, Math.max(0, (paid / total) * 100)) : 0;
  return (
    <div className="min-w-[118px]">
      <div className="font-medium text-[#059669] whitespace-nowrap">{fmt(paid)}</div>
      <div className="mt-1 h-1.5 w-full overflow-hidden bg-[#E5E7EB]" aria-label={`${Math.round(percent)} % payé`}>
        <div className={`h-full ${gray ? "bg-[#9CA3AF]" : "bg-gold"}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

// ── KPICard ────────────────────────────────────────────────────────────────────

function KPICard({
  label, value, sub, icon,
}: {
  label: string; value: string; sub: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="flex-1 min-w-0 border border-[rgba(0,0,0,0.08)] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.05)]">
      <div className="flex items-start justify-between gap-2 mb-2">
        <span className="text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.5px] leading-tight">{label}</span>
        <span className="flex-shrink-0 text-[#777E8B]">{icon}</span>
      </div>
      <div className="text-[18px] font-bold text-[#1A1A2E] leading-tight mb-1">{value}</div>
      <div className="text-[10.5px] text-[#9CA3AF]">{sub}</div>
    </div>
  );
}

// ── SubTabBar ──────────────────────────────────────────────────────────────────

function SubTabBar({
  tabs, active, onSelect, countFn,
  search, onSearchChange, dateFrom, onDateFromChange, dateTo, onDateToChange,
  searchPlaceholder,
}: {
  tabs: [SubTab, string][];
  active: SubTab;
  onSelect: (t: SubTab) => void;
  countFn: (t: SubTab) => number;
  search: string;
  onSearchChange: (value: string) => void;
  dateFrom: string;
  onDateFromChange: (value: string) => void;
  dateTo: string;
  onDateToChange: (value: string) => void;
  searchPlaceholder: string;
}) {
  const hasFilters = Boolean(search || dateFrom || dateTo);

  return (
    <div className="mb-4 flex flex-col gap-2.5 border-y border-black/[0.07] py-2.5 xl:flex-row xl:items-center">
      <div className="relative min-w-0 flex-1 xl:max-w-[280px]">
        <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8B929D]" />
        <input
          type="search"
          autoComplete="off"
          aria-label={searchPlaceholder}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Escape") onSearchChange(""); }}
          placeholder={searchPlaceholder}
          className="h-9 w-full rounded-lg border border-transparent bg-[#F3F4F5] pl-9 pr-9 text-[11.5px] text-[#1A1A2E] placeholder:text-[#8B929D] hover:bg-[#ECEEF0] focus-visible:border-gold focus-visible:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/20"
        />
        {search && (
          <button type="button" onClick={() => onSearchChange("")} aria-label="Effacer la recherche" className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#8B929D] hover:bg-black/[0.05] hover:text-[#374151] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30">
            <X size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      <div role="group" aria-label="Filtrer par statut" className="flex min-w-0 items-center gap-1 overflow-x-auto xl:flex-1">
        {tabs.map(([key, label]) => {
          const count = countFn(key);
          const isActive = active === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelect(key)}
              aria-pressed={isActive}
              className={`flex h-8 flex-shrink-0 items-center whitespace-nowrap rounded-full px-3 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30 ${isActive ? "bg-[#20252D] text-white" : "text-[#626975] hover:bg-[#F1F2F4] hover:text-[#20252D]"}`}
            >
              {label}
              {key !== "all" && count > 0 && <span className={`ml-1.5 tabular-nums text-[9px] ${isActive ? "text-white/65" : "text-[#9298A3]"}`}>{count}</span>}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 xl:ml-auto xl:flex-nowrap">
        <div className="inline-flex h-9 items-center rounded-lg border border-black/[0.09] bg-white px-2 shadow-[0_1px_1px_rgba(13,21,38,0.03)] focus-within:border-gold focus-within:ring-2 focus-within:ring-gold/20">
          <CalendarDays size={13} aria-hidden="true" className="mr-1.5 flex-shrink-0 text-[#8B929D]" />
          <input
            type="date"
            value={dateFrom}
            onChange={(event) => onDateFromChange(event.target.value)}
            onClick={(event) => event.currentTarget.showPicker?.()}
            title="Échéance à partir du"
            aria-label="Échéance à partir du"
            className="invoice-date-input h-8 w-[88px] border-0 bg-transparent px-1 text-[10.5px] tabular-nums text-[#4B5563] focus-visible:outline-none"
          />
          <span aria-hidden="true" className="px-0.5 text-[11px] text-[#B1B6BE]">–</span>
          <input
            type="date"
            value={dateTo}
            onChange={(event) => onDateToChange(event.target.value)}
            onClick={(event) => event.currentTarget.showPicker?.()}
            title="Échéance jusqu'au"
            aria-label="Échéance jusqu'au"
            className="invoice-date-input h-8 w-[88px] border-0 bg-transparent px-1 text-[10.5px] tabular-nums text-[#4B5563] focus-visible:outline-none"
          />
        </div>

        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              onSearchChange("");
              onDateFromChange("");
              onDateToChange("");
            }}
            aria-label="Effacer tous les filtres"
            title="Effacer les filtres"
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-[#7B828D] hover:bg-[#F1F2F4] hover:text-[#20252D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30"
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

// ── PaidModal ──────────────────────────────────────────────────────────────────

function PaidModal({
  item, type, intent, onClose, onSuccess,
}: {
  item: ClientInvoice | SupplierItem;
  type: "client" | "supplier";
  intent: PaymentIntent;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const inv = item as any;
  const isClient = type === "client";
  const total = isClient ? Number(inv.total) : supplierTotal(item as SupplierItem);
  const alreadyPaid = isClient ? clientPaid(item as ClientInvoice) : supplierPaid(item as SupplierItem);
  const solde = isClient ? (item as ClientInvoice).remaining : Math.max(total - alreadyPaid, 0);

  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [mode, setMode] = useState("Virement bancaire");
  const [reference, setReference] = useState("");
  const [paymentIntent, setPaymentIntent] = useState<PaymentIntent>(intent);
  const [montant, setMontant] = useState(intent === "partial" ? "" : solde.toFixed(2));
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const paymentAttempt = useRef<{ payload: string; id: string } | null>(null);

  const montantNum = parseFloat(montant) || 0;
  const isPartial = montantNum > 0 && montantNum < solde;
  const soldeRestant = solde - montantNum;
  const partialAmountInvalid = paymentIntent === "partial" && montantNum >= solde;

  function choosePaymentIntent(nextIntent: PaymentIntent) {
    setPaymentIntent(nextIntent);
    setMontant(nextIntent === "full" ? solde.toFixed(2) : "");
  }

  async function submit() {
    if (!montantNum || montantNum <= 0) return;
    if (!isClient && montantNum > solde) {
      toast.error("Le montant dépasse le solde restant");
      return;
    }
    if (partialAmountInvalid) {
      toast.error("Le paiement partiel doit être inférieur au solde restant");
      return;
    }
    setSaving(true);
    const requestId = paymentRequestIdFor(paymentAttempt, [item.id, montantNum, date, mode, reference, notes]);
    let credit = 0;
    try {
      if (isClient) {
        const result = await recordInvoicePayment({
          requestId,
          invoiceId: item.id,
          amount: montantNum,
          paymentDate: date,
          paymentMethod: mode,
          reference: reference || null,
          notes: notes || null,
        });
        credit = result.collection?.unallocatedCredit ?? 0;
      } else {
        await recordSupplierPayment({
          receiptId: item.id,
          amount: montantNum,
          paymentDate: date,
          paymentMethod: mode,
          reference: reference || null,
          notes: notes || null,
          requestId,
        });
      }
      toast.success(credit > 0 ? `Paiement enregistré. Crédit client non affecté : ${fmt(credit)}`
        : isPartial ? "Paiement partiel enregistré" : "Paiement enregistré");
      onSuccess();
      onClose();
    } catch (err: any) {
      toast.error(err.message ?? "Erreur");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[rgba(0,0,0,0.08)]">
          <h3 className="text-[14px] font-bold text-[#1A1A2E]">
            {isClient
              ? paymentIntent === "partial" ? "Enregistrer un paiement partiel" : "Confirmer l'encaissement"
              : "Confirmer le paiement fournisseur"}
          </h3>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#F3F4F6] text-[#9CA3AF]">
            <X size={14} />
          </button>
        </div>
        <div className="px-5 py-4 space-y-3">
          {/* Summary */}
          <div className="bg-[#F9FAFB] rounded-xl px-3 py-2.5 text-[12px]">
            <div className="font-semibold text-[#1A1A2E]">
              {isClient
                ? inv.invoice_number
                : supplierName(item as SupplierItem)}
            </div>
            <div className="text-[#6B7280] mt-0.5">
              Total : {fmt(total)}
              {alreadyPaid > 0 && <> · {isClient ? "Déjà reçu" : "Déjà payé"} : {fmt(alreadyPaid)} · Solde : {fmt(solde)}</>}
            </div>
          </div>
          {!isClient && (
            <div>
              <label className="field-label">Type de paiement</label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  ["full", "Paiement total"],
                  ["partial", "Paiement partiel"],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={paymentIntent === value}
                    onClick={() => choosePaymentIntent(value)}
                    className={`h-9 rounded-lg border px-3 text-[11.5px] font-semibold transition-colors ${
                      paymentIntent === value
                        ? "border-gold bg-[#FAF3EA] text-[#8A5E25]"
                        : "border-[#D7DADF] bg-white text-[#6B7280] hover:bg-[#F3F4F6]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {/* Date */}
          <div>
            <label className="field-label">Date de paiement</label>
            <input type="date" className="input" value={date} onChange={e => setDate(e.target.value)} />
          </div>
          {/* Mode */}
          <div>
            <label className="field-label">Mode de paiement</label>
            <select className="input" value={mode} onChange={e => setMode(e.target.value)}>
              {["Virement bancaire", "Chèque", "Espèces", "Carte bancaire", "Prélèvement automatique"].map(m => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </div>
          {/* Reference */}
          <div>
            <label className="field-label">Référence / N° chèque (optionnel)</label>
            <input className="input" placeholder="REF-001" value={reference} onChange={e => setReference(e.target.value)} />
          </div>
          {/* Montant */}
          <div>
            <label className="field-label">Montant (MAD)</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={paymentIntent === "partial" ? Math.max(0, solde - 0.01) : solde}
              readOnly={!isClient && paymentIntent === "full"}
              className={`input font-semibold ${!isClient && paymentIntent === "full" ? "bg-[#F3F4F6]" : ""}`}
              value={montant}
              onChange={e => setMontant(e.target.value)}
            />
            {paymentIntent === "partial" && (
              <p className="mt-1.5 text-[10.5px] text-[#8A909B]">
                Saisissez un montant inférieur au solde restant.
              </p>
            )}
            {isPartial && soldeRestant > 0 && (
              <div className="mt-1.5 px-3 py-2 bg-[#FEF3C7] rounded-lg text-[11px] text-[#92400E]">
                Paiement partiel — solde restant : <strong>{fmt(soldeRestant)}</strong>
              </div>
            )}
          </div>
          {/* Notes */}
          <div>
            <label className="field-label">Notes (optionnel)</label>
            <textarea rows={2} className="input resize-none" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Remarques..." />
          </div>
        </div>
        <div className="px-5 pb-5 flex gap-2">
          <button onClick={onClose} className="btn btn-outline flex-1">Annuler</button>
          <button onClick={submit} disabled={saving || montantNum <= 0 || (!isClient && montantNum > solde) || partialAmountInvalid} className="btn btn-gold flex-1">
            {saving
              ? <Loader2 size={13} className="animate-spin" />
              : <><CheckCircle size={13} /> {paymentIntent === "partial" ? "Enregistrer le partiel" : "Confirmer"}</>}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── RelanceModal ───────────────────────────────────────────────────────────────

function RelanceModal({
  invoice, companyName, onClose, onSuccess,
}: {
  invoice: ClientInvoice;
  companyName: string | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const level = Math.min((invoice.relance_count ?? 0) + 1, 3);
  const [activeTab, setActiveTab] = useState<"whatsapp" | "email">("whatsapp");
  const [sending, setSending] = useState(false);

  const clientName = invoice.clients?.name ?? "Client";
  const num = invoice.invoice_number;
  const ttc = fmt(invoice.remaining);
  const dueStr = invoice.due_date ? fmtDate(invoice.due_date) : "—";
  const company = companyName ?? "";

  const messages = [
    `Bonjour ${clientName},\n\nJ'espère que vous allez bien.\nJe me permets de vous rappeler que la facture *${num}* dont le solde restant est de *${ttc}* est arrivée à échéance le *${dueStr}*.\n\nPourriez-vous nous indiquer la date de règlement prévue ?\n\nMerci d'avance,\n${company}`,
    `Bonjour ${clientName},\n\nSauf erreur de notre part, la facture *${num}* dont le solde restant est présente un solde restant de *${ttc}* depuis le *${dueStr}*.\n\nNous vous remercions de bien vouloir régulariser cette situation dans les meilleurs délais.\n\n${company}`,
    `Bonjour ${clientName},\n\nMalgré nos relances précédentes, la facture *${num}* présente un solde restant de *${ttc}*.\n\nSans règlement sous 48h, nous serons contraints de prendre les mesures appropriées.\n\n${company}`,
  ];

  const levelLabels = ["1ère relance", "2ème relance", "3ème relance"];
  const levelColors = ["#059669", "#D97706", "#DC2626"];
  const message = messages[level - 1];

  const rawPhone = invoice.clients?.whatsapp || invoice.clients?.phone || null;
  const waUrl = rawPhone
    ? `https://wa.me/${formatPhone(rawPhone).replace("+", "")}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  async function trackRelance() {
    setSending(true);
    try {
      const supabase = createClient();
      await supabase.from("invoices").update({
        relance_count: (invoice.relance_count ?? 0) + 1,
        last_relance_at: new Date().toISOString(),
      }).eq("id", invoice.id);
      toast.success(`${levelLabels[level - 1]} envoyée`);
      onSuccess();
      onClose();
    } catch {
      toast.error("Erreur");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[rgba(0,0,0,0.08)]">
          <div className="flex items-center gap-2">
            <h3 className="text-[14px] font-bold text-[#1A1A2E]">Envoyer une relance</h3>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full"
              style={{ background: `${levelColors[level - 1]}20`, color: levelColors[level - 1] }}>
              {levelLabels[level - 1]}
            </span>
          </div>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#F3F4F6] text-[#9CA3AF]">
            <X size={14} />
          </button>
        </div>
        {/* Tabs */}
        <div className="flex gap-1 px-5 pt-3">
          {(["whatsapp", "email"] as const).map(t => (
            <button key={t} onClick={() => setActiveTab(t)}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-all ${
                activeTab === t ? "bg-[#1A1A2E] text-white" : "text-[#6B7280] hover:bg-[#F3F4F6]"
              }`}>
              {t === "whatsapp" ? <><MessageCircle size={13} /> WhatsApp</> : <><Mail size={13} /> Email</>}
            </button>
          ))}
        </div>
        {/* Message preview */}
        <div className="px-5 py-4">
          <div className="bg-[#F9F9F6] border border-[rgba(0,0,0,0.08)] rounded-xl p-3 max-h-52 overflow-y-auto">
            <pre className="text-[12px] text-[#374151] whitespace-pre-wrap font-sans leading-relaxed">{message}</pre>
          </div>
          {invoice.relance_count && invoice.relance_count > 0 ? (
            <p className="text-[10.5px] text-[#9CA3AF] mt-2">
              {invoice.relance_count} relance{invoice.relance_count > 1 ? "s" : ""} déjà envoyée{invoice.relance_count > 1 ? "s" : ""}
              {invoice.last_relance_at && ` · Dernière : ${fmtDate(invoice.last_relance_at.slice(0, 10))}`}
            </p>
          ) : null}
        </div>
        <div className="px-5 pb-5 flex gap-2">
          <button onClick={onClose} className="btn btn-outline flex-1">Annuler</button>
          {activeTab === "whatsapp" ? (
            <a href={waUrl} target="_blank" rel="noopener noreferrer"
              onClick={() => { setTimeout(trackRelance, 300); }}
              className="btn btn-gold flex-1 text-center flex items-center justify-center gap-1.5 no-underline">
              <Send size={13} /> Ouvrir WhatsApp
            </a>
          ) : (
            <button onClick={trackRelance} disabled={sending} className="btn btn-gold flex-1">
              {sending ? <Loader2 size={13} className="animate-spin" /> : <><Mail size={13} /> Copier &amp; Envoyer</>}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── AgingTable ─────────────────────────────────────────────────────────────────

function AgingTable({ items, type }: { items: any[]; type: "client" | "supplier" }) {
  type Group = { name: string; courant: number; d30: number; d60: number; d90: number; d90plus: number };
  const groups: Record<string, Group> = {};

  for (const item of items) {
    let name: string;
    let solde: number;
    let days: number | null;

    if (type === "client") {
      if ((item as ClientInvoice).settlement === "settled") continue;
      name = item.clients?.name ?? "Client inconnu";
      solde = (item as ClientInvoice).remaining;
      days = daysFromNow(item.due_date);
    } else {
      name = supplierName(item);
      if (isSupplierPaid(item)) continue;
      solde = supplierTotal(item) - supplierPaid(item);
      days = daysFromNow(item.ocr_data?.due_date ?? null);
    }

    if (solde <= 0.01) continue;
    if (!groups[name]) groups[name] = { name, courant: 0, d30: 0, d60: 0, d90: 0, d90plus: 0 };
    const g = groups[name];
    if (days === null || days >= 0) g.courant += solde;
    else if (days >= -30) g.d30 += solde;
    else if (days >= -60) g.d60 += solde;
    else if (days >= -90) g.d90 += solde;
    else g.d90plus += solde;
  }

  const rows = Object.values(groups);
  if (rows.length === 0) {
    return (
      <div className="text-center py-8 text-[12px] text-[#9CA3AF]">
        {type === "client" ? "Aucune créance client à analyser" : "Aucune dette fournisseur à analyser"}
      </div>
    );
  }

  const totals = rows.reduce(
    (acc, r) => ({ courant: acc.courant + r.courant, d30: acc.d30 + r.d30, d60: acc.d60 + r.d60, d90: acc.d90 + r.d90, d90plus: acc.d90plus + r.d90plus }),
    { courant: 0, d30: 0, d60: 0, d90: 0, d90plus: 0 }
  );

  function ACell({ v, bg }: { v: number; bg?: string }) {
    if (v < 0.01) return <td className="px-3 py-2 text-right text-[#D1D5DB] text-[11.5px]">—</td>;
    return <td className="px-3 py-2 text-right text-[11.5px] font-medium rounded" style={{ background: bg }}>{fmt(v)}</td>;
  }

  return (
    <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl overflow-hidden" style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
      <div className="overflow-x-auto">
        <table className="w-full text-[11.5px] min-w-[700px]">
          <thead>
            <tr className="bg-[#F9F9F6] border-b border-[rgba(0,0,0,0.08)]">
              {[type === "client" ? "Client" : "Fournisseur", "Courant", "1–30j", "31–60j", "61–90j", "90j+", "Total"].map((h, i) => (
                <th key={h} className={`px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] ${i === 0 ? "text-left" : "text-right"}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const total = row.courant + row.d30 + row.d60 + row.d90 + row.d90plus;
              return (
                <tr key={i} className="border-b border-[rgba(0,0,0,0.04)] hover:bg-gold/[0.03]">
                  <td className="px-3 py-2 font-medium text-[#1A1A2E]">{row.name}</td>
                  <ACell v={row.courant} />
                  <ACell v={row.d30} bg={row.d30 > 0 ? "#FFFBEB" : undefined} />
                  <ACell v={row.d60} bg={row.d60 > 0 ? "#FEF3C7" : undefined} />
                  <ACell v={row.d90} bg={row.d90 > 0 ? "#FED7AA" : undefined} />
                  <ACell v={row.d90plus} bg={row.d90plus > 0 ? "#FEE2E2" : undefined} />
                  <td className="px-3 py-2 text-right font-bold text-[#1A1A2E]">{fmt(total)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-[rgba(0,0,0,0.1)] bg-[#F9F9F6]">
              <td className="px-3 py-2 font-bold text-[11.5px] text-[#1A1A2E]">Total</td>
              {[totals.courant, totals.d30, totals.d60, totals.d90, totals.d90plus].map((v, i) => (
                <td key={i} className="px-3 py-2 text-right font-bold text-[11.5px] text-[#1A1A2E]">{fmt(v)}</td>
              ))}
              <td className="px-3 py-2 text-right font-bold text-[12px] text-gold">
                {fmt(totals.courant + totals.d30 + totals.d60 + totals.d90 + totals.d90plus)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

// ── Clients Section ────────────────────────────────────────────────────────────

const CLIENT_SUBTABS: [SubTab, string][] = [
  ["all", "Toutes"],
  ["partial", "Partiel"],
  ["overdue", "En retard"],
  ["week", "Cette semaine"],
  ["upcoming", "À venir"],
  ["paid", "Soldées"],
];

function ClientsSection({
  invoices, agingOpen, setAgingOpen, filtered, subTab, setSubTab, countFn,
  onPayment, onRelance,
  search, setSearch, dateFrom, setDateFrom, dateTo, setDateTo,
}: {
  invoices: ClientInvoice[];
  agingOpen: boolean;
  setAgingOpen: (value: boolean) => void;
  filtered: ClientInvoice[];
  subTab: SubTab;
  setSubTab: (t: SubTab) => void;
  countFn: (t: SubTab) => number;
  onPayment: (inv: ClientInvoice, intent: PaymentIntent) => void;
  onRelance: (inv: ClientInvoice) => void;
  companyName: string | null;
  search: string;
  setSearch: (value: string) => void;
  dateFrom: string;
  setDateFrom: (value: string) => void;
  dateTo: string;
  setDateTo: (value: string) => void;
}) {
  const [sortKey, setSortKey] = useState<ClientPaymentSortKey>("due");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");

  function handleSort(nextKey: ClientPaymentSortKey) {
    const next = nextSort(sortKey, sortDirection, nextKey);
    setSortKey(next.key);
    setSortDirection(next.direction);
  }

  const sorted = useMemo(() => {
    const valueFor = (invoice: ClientInvoice, key: ClientPaymentSortKey): string | number | null => {
      const paid = clientPaid(invoice);
      const balance = invoice.remaining;
      switch (key) {
        case "number": return invoice.invoice_number;
        case "client": return invoice.clients?.name ?? "";
        case "issue": return invoice.issue_date;
        case "due": return invoice.due_date ?? "";
        case "total": return Number(invoice.total ?? 0);
        case "paid": return paid;
        case "balance": return balance;
        case "late": return daysFromNow(invoice.due_date) ?? 99999;
        case "status": return invoice.settlement;
        default: return "";
      }
    };
    return [...filtered].sort((a, b) => compareValues(valueFor(a, sortKey), valueFor(b, sortKey), sortDirection));
  }, [filtered, sortKey, sortDirection]);

  return (
    <div>
      <SubTabBar
        tabs={CLIENT_SUBTABS}
        active={subTab}
        onSelect={setSubTab}
        countFn={countFn}
        search={search}
        onSearchChange={setSearch}
        dateFrom={dateFrom}
        onDateFromChange={setDateFrom}
        dateTo={dateTo}
        onDateToChange={setDateTo}
        searchPlaceholder="Client ou N° facture..."
      />

      {filtered.length === 0 ? (
        <div className="bg-white border border-[rgba(0,0,0,0.07)] rounded-xl px-5 py-10 text-center" style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
          <p className="text-[13px] font-medium text-[#6B7280]">Aucune facture dans cet onglet</p>
        </div>
      ) : (
        <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl overflow-hidden" style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px] min-w-[900px]">
              <thead>
                <tr className="bg-[#F9F9F6] border-b border-[rgba(0,0,0,0.08)]">
                  <SortableTh sortKey="number" label="N° Facture" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="client" label="Client" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="issue" label="Émission" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="due" label="Échéance" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="total" label="TTC" activeKey={sortKey} direction={sortDirection} onSort={handleSort} align="left" className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="paid" label="Reçu" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="balance" label="Solde" activeKey={sortKey} direction={sortDirection} onSort={handleSort} align="left" className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="late" label="Retard" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="status" label="Statut" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="min-w-[112px] px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <th className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((inv, idx) => {
                  const montantRecu = clientPaid(inv);
                  const solde = inv.remaining;
                  const isPaid = inv.settlement === "settled";
                  const isPartial = inv.settlement === "partial";
                  return (
                    <tr key={inv.id} className={`border-b border-[rgba(0,0,0,0.04)] hover:bg-gold/[0.03] transition-colors ${idx % 2 === 1 ? "bg-[#FAFAFA]" : ""}`}>
                      <td className="px-3 py-2.5 font-mono font-semibold text-[#1A1A2E] whitespace-nowrap text-[11px]">{inv.invoice_number}</td>
                      <td className="px-3 py-2.5 font-medium text-[#1A1A2E] max-w-[130px] truncate">{inv.clients?.name ?? "—"}</td>
                      <td className="px-3 py-2.5 text-[#6B7280] whitespace-nowrap">{fmtDate(inv.issue_date)}</td>
                      <td className="px-3 py-2.5 text-[#6B7280] whitespace-nowrap">{inv.due_date ? fmtDate(inv.due_date) : <span className="text-[#D1D5DB]">—</span>}</td>
                      <td className="px-3 py-2.5 font-semibold text-[#1A1A2E] whitespace-nowrap">{fmt(Number(inv.total))}</td>
                      <td className="px-3 py-2.5">
                        {isPartial
                          ? <PaymentProgress paid={montantRecu} total={Number(inv.total)} gray />
                          : montantRecu > 0
                            ? <span className="text-[#059669] whitespace-nowrap">{fmt(montantRecu)}</span>
                            : <span className="text-[#D1D5DB]">—</span>}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-[#1A1A2E] whitespace-nowrap">
                        {fmt(solde)}
                        {inv.credited > 0 && <div className="mt-1 text-[10px] font-normal text-[#6B7280]">Avoirs déduits : {fmt(inv.credited)}</div>}
                        {inv.credit_note_ids.map((id, index) => <a key={id} href={`/f/${id}`} target="_blank" rel="noopener noreferrer" className="mt-1 block text-[10px] font-normal underline underline-offset-2">Consulter l’avoir {index + 1}</a>)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap"><DaysCell dueDate={inv.due_date} isPaid={isPaid} settledLabel="Soldée" /></td>
                      <td className="min-w-[112px] whitespace-nowrap px-3 py-2.5">{isPaid ? <DocumentStatusBadge status="paid" label={inv.credited > 0 ? "Soldée avec avoir" : "Soldée"} /> : <StatusBadge status={isPartial ? "partiellement_payee" : "sent"} dueDate={inv.due_date} />}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          {!isPaid && (
                            <button onClick={() => onPayment(inv, "full")}
                              className="flex h-7 w-[76px] items-center justify-center rounded-lg border border-transparent bg-gold text-[11px] font-semibold text-white transition-colors hover:bg-[#B8823A]">
                              Encaisser
                            </button>
                          )}
                          {!isPaid && (
                            <button onClick={() => onRelance(inv)}
                              className="flex h-7 w-[76px] items-center justify-center rounded-lg border border-[#D7DADF] bg-[#F1F2F3] text-[11px] font-semibold text-[#4B5563] shadow-[0_1px_2px_rgba(13,21,38,0.05)] transition-colors hover:border-[#C7CBD1] hover:bg-[#E5E7EB] hover:text-[#374151]">
                              Relancer
                            </button>
                          )}
                          <a
                            href={`/f/${inv.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ui-control flex h-7 items-center justify-center border border-[#D7DADF] bg-[#F1F2F3] px-3 text-[11px] font-semibold text-[#4B5563] shadow-[0_1px_2px_rgba(13,21,38,0.05)] transition-colors hover:border-[#C7CBD1] hover:bg-[#E5E7EB] hover:text-[#374151]"
                          >
                            Voir
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Aging */}
      <button
        onClick={() => setAgingOpen(!agingOpen)}
        className="mt-4 flex items-center gap-2 text-[12px] font-semibold text-[#6B7280] hover:text-[#1A1A2E] transition-colors"
      >
        {agingOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        Analyse par ancienneté (vieillissement)
      </button>
      {agingOpen && (
        <div className="mt-2">
          <AgingTable items={invoices} type="client" />
        </div>
      )}
    </div>
  );
}

// ── Suppliers Section ──────────────────────────────────────────────────────────

const SUPPLIER_SUBTABS: [SubTab, string][] = [
  ["all", "Toutes"],
  ["partial", "Partiel"],
  ["overdue", "En retard"],
  ["week", "Cette semaine"],
  ["upcoming", "À venir"],
  ["paid", "Payées"],
];

function SuppliersSection({
  items, agingOpen, setAgingOpen, filtered, subTab, setSubTab, countFn,
  onPayment,
  search, setSearch, dateFrom, setDateFrom, dateTo, setDateTo,
}: {
  items: SupplierItem[];
  agingOpen: boolean;
  setAgingOpen: (value: boolean) => void;
  filtered: SupplierItem[];
  subTab: SubTab;
  setSubTab: (t: SubTab) => void;
  countFn: (t: SubTab) => number;
  onPayment: (item: SupplierItem, intent: PaymentIntent) => void;
  search: string;
  setSearch: (value: string) => void;
  dateFrom: string;
  setDateFrom: (value: string) => void;
  dateTo: string;
  setDateTo: (value: string) => void;
}) {
  const [sortKey, setSortKey] = useState<SupplierPaymentSortKey>("due");
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");

  function handleSort(nextKey: SupplierPaymentSortKey) {
    const next = nextSort(sortKey, sortDirection, nextKey);
    setSortKey(next.key);
    setSortDirection(next.direction);
  }

  const sorted = useMemo(() => {
    const valueFor = (item: SupplierItem, key: SupplierPaymentSortKey): string | number | null => {
      const total = supplierTotal(item);
      const paid = supplierPaid(item);
      const balance = Math.max(total - paid, 0);
      const dueDate = item.ocr_data?.due_date ?? null;
      switch (key) {
        case "supplier": return supplierName(item);
        case "reference": return item.ocr_data?.receipt_number ?? "";
        case "received": return item.created_at?.slice(0, 10) ?? "";
        case "due": return dueDate ?? "";
        case "total": return total;
        case "paid": return paid;
        case "balance": return balance;
        case "late": return daysFromNow(dueDate) ?? 99999;
        case "status": return isSupplierPaid(item) ? "paid" : (dueDate && daysFromNow(dueDate) !== null && (daysFromNow(dueDate) ?? 1) < 0) ? "overdue" : "sent";
        default: return "";
      }
    };
    return [...filtered].sort((a, b) => compareValues(valueFor(a, sortKey), valueFor(b, sortKey), sortDirection));
  }, [filtered, sortKey, sortDirection]);

  return (
    <div>
      <SubTabBar
        tabs={SUPPLIER_SUBTABS}
        active={subTab}
        onSelect={setSubTab}
        countFn={countFn}
        search={search}
        onSearchChange={setSearch}
        dateFrom={dateFrom}
        onDateFromChange={setDateFrom}
        dateTo={dateTo}
        onDateToChange={setDateTo}
        searchPlaceholder="Fournisseur ou référence..."
      />

      {filtered.length === 0 ? (
        <div className="bg-white border border-[rgba(0,0,0,0.07)] rounded-xl px-5 py-10 text-center" style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
          <p className="text-[13px] font-medium text-[#6B7280]">Aucune facture fournisseur dans cet onglet</p>
          <p className="text-[11.5px] text-[#9CA3AF] mt-1">
            Les factures fournisseurs confirmées dans Achats apparaissent ici.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl overflow-hidden" style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px] min-w-[900px]">
              <thead>
                <tr className="bg-[#F9F9F6] border-b border-[rgba(0,0,0,0.08)]">
                  <SortableTh sortKey="supplier" label="Fournisseur" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="reference" label="Référence" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="received" label="Réception" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="due" label="Échéance" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="total" label="TTC" activeKey={sortKey} direction={sortDirection} onSort={handleSort} align="left" className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="paid" label="Payé" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="balance" label="Solde" activeKey={sortKey} direction={sortDirection} onSort={handleSort} align="left" className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="late" label="Retard" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <SortableTh sortKey="status" label="Statut" activeKey={sortKey} direction={sortDirection} onSort={handleSort} className="min-w-[112px] px-3 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap" />
                  <th className="px-2 py-2.5 text-[10.5px] font-semibold text-[#6B7280] uppercase tracking-[0.4px] text-left whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((item, idx) => {
                  const total = supplierTotal(item);
                  const paid = supplierPaid(item);
                  const solde = Math.max(total - paid, 0);
                  const isPaid = isSupplierPaid(item);
                  const isPartial = !isPaid && paid > 0 && paid < total;
                  const dueDate = item.ocr_data?.due_date ?? null;
                  return (
                    <tr key={item.id} className={`border-b border-[rgba(0,0,0,0.04)] hover:bg-gold/[0.03] transition-colors ${idx % 2 === 1 ? "bg-[#FAFAFA]" : ""}`}>
                      <td className="px-3 py-2.5 font-medium text-[#1A1A2E] max-w-[140px] truncate">{supplierName(item)}</td>
                      <td className="px-3 py-2.5 text-[#6B7280] font-mono text-[10.5px]">{item.ocr_data?.receipt_number ?? <span className="text-[#D1D5DB]">—</span>}</td>
                      <td className="px-3 py-2.5 text-[#6B7280] whitespace-nowrap">{fmtDate(item.created_at?.slice(0, 10))}</td>
                      <td className="px-3 py-2.5 text-[#6B7280] whitespace-nowrap">{dueDate ? fmtDate(dueDate) : <span className="text-[#D1D5DB]">—</span>}</td>
                      <td className="px-3 py-2.5 font-semibold text-[#1A1A2E] whitespace-nowrap">{fmt(total)}</td>
                      <td className="px-3 py-2.5">
                        {isPartial
                          ? <PaymentProgress paid={paid} total={total} />
                          : paid > 0
                            ? <span className="text-[#059669] whitespace-nowrap">{fmt(paid)}</span>
                            : <span className="text-[#D1D5DB]">—</span>}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-[#1A1A2E] whitespace-nowrap">{fmt(solde)}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap"><DaysCell dueDate={dueDate} isPaid={isPaid} /></td>
                      <td className="min-w-[112px] whitespace-nowrap px-3 py-2.5"><StatusBadge status={isPaid ? "paid" : isPartial ? "partiellement_payee" : (dueDate && daysFromNow(dueDate) !== null && (daysFromNow(dueDate) ?? 1) < 0) ? "overdue" : "sent"} dueDate={dueDate} /></td>
                      <td className="px-2 py-2.5">
                        <div className="flex items-center gap-1">
                          {!isPaid && (
                            <button onClick={() => onPayment(item, "full")}
                              className="flex h-7 items-center justify-center whitespace-nowrap rounded-lg border border-transparent bg-gold px-3 text-[11px] font-semibold text-white transition-colors hover:bg-[#B8823A]">
                              Marquer comme payé
                            </button>
                          )}
                          <a
                            href={`/api/receipts/${encodeURIComponent(item.id)}/content`}
                            target="_blank"
                            rel="noreferrer"
                            className="ui-control flex h-7 w-16 cursor-pointer items-center justify-center border border-[#D7DADF] bg-[#F1F2F3] font-sans text-[11px] font-semibold text-[#4B5563] no-underline shadow-[0_1px_2px_rgba(13,21,38,0.05)] transition-colors hover:border-[#C7CBD1] hover:bg-[#E5E7EB] hover:text-[#374151]">
                            Voir
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Aging */}
      <button
        onClick={() => setAgingOpen(!agingOpen)}
        className="mt-4 flex items-center gap-2 text-[12px] font-semibold text-[#6B7280] hover:text-[#1A1A2E] transition-colors"
      >
        {agingOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        Analyse par ancienneté (vieillissement)
      </button>
      {agingOpen && (
        <div className="mt-2">
          <AgingTable items={items} type="supplier" />
        </div>
      )}
    </div>
  );
}

// ── Main SuiviClient ───────────────────────────────────────────────────────────

interface SuiviClientProps {
  mode: "clients" | "suppliers";
  initialSubTab?: SubTab;
  receivables: CustomerReceivablesResult;
  supplierItems: SupplierItem[];
  companyId: string | null;
  companyName?: string | null;
  dossierId?: string | null;
}

export default function SuiviClient({
  mode: mainTab,
  initialSubTab = "all",
  receivables: initialReceivables,
  supplierItems: initSuppliers,
  companyName = null,
  dossierId = null,
}: SuiviClientProps) {
  const ownerId = useAccountOwnerId();
  const { period: globalPeriod } = useGlobalPeriod();
  const [receivables, setReceivables] = useState(initialReceivables);
  const availableReceivables = receivables.status === "ok" || receivables.status === "empty" ? receivables : null;
  const clientInvoices = availableReceivables?.invoices ?? EMPTY_CLIENT_INVOICES;
  const [supplierItems, setSupplierItems] = useState(initSuppliers);
  const [clientSubTab, setClientSubTab] = useState<SubTab>(initialSubTab);
  const [supplierSubTab, setSupplierSubTab] = useState<SubTab>(initialSubTab);
  const [paidModal, setPaidModal] = useState<{ item: ClientInvoice | SupplierItem; type: "client" | "supplier"; intent: PaymentIntent } | null>(null);
  const [relanceModal, setRelanceModal] = useState<ClientInvoice | null>(null);
  const [agingOpen, setAgingOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  useEffect(() => {
    const useGlobalDates = mainTab === "suppliers" && initialSubTab === "all";
    setDateFrom(useGlobalDates ? globalPeriod.start : "");
    setDateTo(useGlobalDates ? globalPeriod.end : "");
  }, [globalPeriod.start, globalPeriod.end, initialSubTab, mainTab]);

  const todayStr = availableReceivables?.as_of ?? receivablesToday();
  const weekDate = new Date(`${todayStr}T12:00:00Z`);
  weekDate.setUTCDate(weekDate.getUTCDate() + 7);
  const weekStr = weekDate.toISOString().slice(0, 10);

  async function reload() {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    try {
      if (mainTab === "clients") {
        const response = await fetch(`/api/customer-receivables${dossierId ? `?dossier_id=${encodeURIComponent(dossierId)}` : ""}`, { cache: "no-store" });
        const result = await response.json() as CustomerReceivablesResult;
        if (!["ok", "empty", "forbidden", "unavailable"].includes(result.status)) throw new Error("Réponse de créances invalide.");
        setReceivables(result);
      } else {
        let supplierQuery = supabase.from("receipts").select("*").eq("user_id", ownerId).eq("status", "matched");
        supplierQuery = dossierId ? supplierQuery.eq("dossier_id", dossierId) : supplierQuery.is("dossier_id", null);
        const { data, error } = await supplierQuery;
        if (error) throw error;
        setSupplierItems((data ?? []).filter((r: SupplierItem) =>
          r.ocr_data?.document_type !== "avoir" && r.ocr_data?.is_supplier_invoice !== false
        ));
      }
    } catch {
      setReceivables({ status: "unavailable", message: "Les soldes n’ont pas pu être actualisés. Rechargez la page avant d’effectuer une autre opération." });
      toast.error(mainTab === "clients" ? "Impossible d’actualiser le recouvrement." : "Impossible d’actualiser les paiements fournisseurs.");
    }
  }

  // ── KPI calculations ──────────────────────────────────────────────────────

  const unpaidClients = clientInvoices.filter(i => i.remaining > 0);
  const totalAEncaisser = availableReceivables?.outstanding ?? 0;
  const overdueClients = unpaidClients.filter(i => i.due_date && i.due_date < todayStr);
  const totalEnRetardClients = availableReceivables?.overdue ?? 0;

  const unpaidSuppliers = supplierItems.filter(i => !isSupplierPaid(i));
  const totalAPayer = unpaidSuppliers.reduce((s, i) => s + Math.max(supplierTotal(i) - supplierPaid(i), 0), 0);
  const overdueSuppliers = unpaidSuppliers.filter(i => {
    const dd = i.ocr_data?.due_date;
    return dd && dd < todayStr;
  });
  const totalEnRetardSuppliers = overdueSuppliers.reduce((s, i) => s + Math.max(supplierTotal(i) - supplierPaid(i), 0), 0);

  // ── Filtering ─────────────────────────────────────────────────────────────

  const filteredClients = useMemo(() => {
    let result: ClientInvoice[];
    switch (clientSubTab) {
      case "overdue": result = clientInvoices.filter(i => i.remaining > 0 && i.due_date && i.due_date < todayStr); break;
      case "partial": result = clientInvoices.filter(i => i.remaining > 0 && i.settlement === "partial"); break;
      case "week": result = clientInvoices.filter(i => i.remaining > 0 && i.due_date && i.due_date >= todayStr && i.due_date <= weekStr); break;
      case "upcoming": result = clientInvoices.filter(i => i.remaining > 0 && (!i.due_date || i.due_date > weekStr)); break;
      case "paid": result = clientInvoices.filter(i => i.settlement === "settled"); break;
      default: result = clientInvoices;
    }

    const query = search.trim().toLocaleLowerCase("fr");
    return result
      .filter((invoice) => {
        if (!query) return true;
        return [
          invoice.invoice_number,
          invoice.clients?.name,
          invoice.clients?.email,
          invoice.clients?.phone,
        ].some((value) => value?.toLocaleLowerCase("fr").includes(query));
      })
      .filter((invoice) => {
        if (dateFrom && (!invoice.due_date || invoice.due_date < dateFrom)) return false;
        if (dateTo && (!invoice.due_date || invoice.due_date > dateTo)) return false;
        return true;
      });
  }, [clientInvoices, clientSubTab, todayStr, weekStr, search, dateFrom, dateTo]);

  const filteredSuppliers = useMemo(() => {
    let result: SupplierItem[];
    switch (supplierSubTab) {
      case "overdue": result = supplierItems.filter(i => !isSupplierPaid(i) && i.ocr_data?.due_date && i.ocr_data.due_date < todayStr); break;
      case "partial": result = supplierItems.filter(i => !isSupplierPaid(i) && supplierPaid(i) > 0 && supplierPaid(i) < supplierTotal(i)); break;
      case "week": result = supplierItems.filter(i => !isSupplierPaid(i) && i.ocr_data?.due_date && i.ocr_data.due_date >= todayStr && i.ocr_data.due_date <= weekStr); break;
      case "upcoming": result = supplierItems.filter(i => !isSupplierPaid(i) && (!i.ocr_data?.due_date || i.ocr_data.due_date > weekStr)); break;
      case "paid": result = supplierItems.filter(i => isSupplierPaid(i)); break;
      default: result = supplierItems;
    }

    const query = search.trim().toLocaleLowerCase("fr");
    return result
      .filter((item) => {
        if (!query) return true;
        return [
          supplierName(item),
          item.ocr_data?.receipt_number,
          item.file_name,
        ].some((value) => value?.toLocaleLowerCase("fr").includes(query));
      })
      .filter((item) => {
        const dueDate = item.ocr_data?.due_date ?? null;
        if (dateFrom && (!dueDate || dueDate < dateFrom)) return false;
        if (dateTo && (!dueDate || dueDate > dateTo)) return false;
        return true;
      });
  }, [supplierItems, supplierSubTab, todayStr, weekStr, search, dateFrom, dateTo]);

  function clientCount(tab: SubTab) {
    switch (tab) {
      case "overdue": return clientInvoices.filter(i => i.remaining > 0 && i.due_date && i.due_date < todayStr).length;
      case "partial": return clientInvoices.filter(i => i.remaining > 0 && i.settlement === "partial").length;
      case "week": return clientInvoices.filter(i => i.remaining > 0 && i.due_date && i.due_date >= todayStr && i.due_date <= weekStr).length;
      case "upcoming": return clientInvoices.filter(i => i.remaining > 0 && (!i.due_date || i.due_date > weekStr)).length;
      case "paid": return clientInvoices.filter(i => i.settlement === "settled").length;
      default: return clientInvoices.length;
    }
  }

  function supplierCount(tab: SubTab) {
    switch (tab) {
      case "overdue": return supplierItems.filter(i => !isSupplierPaid(i) && i.ocr_data?.due_date && i.ocr_data.due_date < todayStr).length;
      case "partial": return supplierItems.filter(i => !isSupplierPaid(i) && supplierPaid(i) > 0 && supplierPaid(i) < supplierTotal(i)).length;
      case "week": return supplierItems.filter(i => !isSupplierPaid(i) && i.ocr_data?.due_date && i.ocr_data.due_date >= todayStr && i.ocr_data.due_date <= weekStr).length;
      case "upcoming": return supplierItems.filter(i => !isSupplierPaid(i) && (!i.ocr_data?.due_date || i.ocr_data.due_date > weekStr)).length;
      case "paid": return supplierItems.filter(i => isSupplierPaid(i)).length;
      default: return supplierItems.length;
    }
  }

  return (
    <VStack gap={0}>
      {/* ── KPI Cards ──────────────────────────────────────────────────────── */}
      <Grid columns={2} gap={3} className="mb-6">
        {mainTab === "clients" ? <>
        <KPICard
          label="À encaisser"
          value={availableReceivables ? fmt(totalAEncaisser) : "Indisponible"}
          sub={availableReceivables ? `${unpaidClients.length} facture${unpaidClients.length !== 1 ? "s" : ""} · solde actuel` : "Accès ou données indisponibles"}
          icon={<TrendingUp size={16} />}
        />
        <KPICard
          label="Clients en retard"
          value={availableReceivables ? fmt(totalEnRetardClients) : "Indisponible"}
          sub={availableReceivables ? `${overdueClients.length} facture${overdueClients.length !== 1 ? "s" : ""}` : "Aucun montant calculé"}
          icon={<AlertCircle size={16} />}
        />
        </> : <>
        <KPICard
          label="À payer fournisseurs"
          value={fmt(totalAPayer)}
          sub={`${unpaidSuppliers.length} facture${unpaidSuppliers.length !== 1 ? "s" : ""} fournisseur${unpaidSuppliers.length !== 1 ? "s" : ""}`}
          icon={<TrendingDown size={16} />}
        />
        <KPICard
          label="Fournisseurs en retard"
          value={fmt(totalEnRetardSuppliers)}
          sub={`${overdueSuppliers.length} facture${overdueSuppliers.length !== 1 ? "s" : ""}`}
          icon={<AlertCircle size={16} />}
        />
        </>}
      </Grid>

      {/* ── Sections ───────────────────────────────────────────────────────── */}
      {mainTab === "clients" && !availableReceivables && "message" in receivables && (
        <p role="alert" className="mb-4 border border-amber-200 bg-amber-50 p-4 text-[13px] text-amber-900">{receivables.message}</p>
      )}
      {mainTab === "clients" && availableReceivables && (
        <div className="mb-4 space-y-1 text-[12px] text-[#6B7280]">
          <p>Soldes au {fmtDate(availableReceivables.as_of)}, après encaissements confirmés et avoirs liés. Les filtres ci-dessous limitent la liste par échéance, pas les totaux actuels.</p>
          {availableReceivables.unapplied_credit > 0 && <p>Avoirs sans facture liée admissible : {fmt(availableReceivables.unapplied_credit)}.</p>}
          {availableReceivables.warnings.map(warning => <p key={warning} className="text-amber-800">{warning}</p>)}
        </div>
      )}
      {mainTab === "clients" && availableReceivables && (
        <ClientsSection
          invoices={clientInvoices}
          agingOpen={agingOpen}
          setAgingOpen={setAgingOpen}
          filtered={filteredClients}
          subTab={clientSubTab}
          setSubTab={setClientSubTab}
          countFn={clientCount}
          onPayment={(inv, intent) => setPaidModal({ item: inv, type: "client", intent })}
          onRelance={inv => setRelanceModal(inv)}
          companyName={companyName}
          search={search}
          setSearch={setSearch}
          dateFrom={dateFrom}
          setDateFrom={setDateFrom}
          dateTo={dateTo}
          setDateTo={setDateTo}
        />
      )}
      {mainTab === "suppliers" && (
        <SuppliersSection
          items={supplierItems}
          agingOpen={agingOpen}
          setAgingOpen={setAgingOpen}
          filtered={filteredSuppliers}
          subTab={supplierSubTab}
          setSubTab={setSupplierSubTab}
          countFn={supplierCount}
          onPayment={(item, intent) => setPaidModal({ item, type: "supplier", intent })}
          search={search}
          setSearch={setSearch}
          dateFrom={dateFrom}
          setDateFrom={setDateFrom}
          dateTo={dateTo}
          setDateTo={setDateTo}
        />
      )}

      {/* ── Modals ─────────────────────────────────────────────────────────── */}
      {paidModal && (
        <PaidModal
          item={paidModal.item}
          type={paidModal.type}
          intent={paidModal.intent}
          onClose={() => setPaidModal(null)}
          onSuccess={reload}
        />
      )}
      {relanceModal && (
        <RelanceModal
          invoice={relanceModal}
          companyName={companyName}
          onClose={() => setRelanceModal(null)}
          onSuccess={reload}
        />
      )}
    </VStack>
  );
}
