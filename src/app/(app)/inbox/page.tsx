"use client";

import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { useWorkspaceState, useWorkspaceDirty } from "@/hooks/useWorkspaceState";
import OpenWorkspaceTab from "@/components/OpenWorkspaceTab";
import { GmailLogo, OutlookLogo } from "@/components/IntegrationLogos";
import Link from "next/link";
import { supplierSummaries, type SupplierSummary } from "@/lib/supplier-profiles";

import { useEffect, useRef, useState, useCallback, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { WORKSPACE_INTEGRATIONS_PATH } from "@/lib/workspace-integrations";
import { createClient } from "@/lib/supabase/client";
import { visibleDocumentAreas } from "@/lib/document-area";
import type { Receipt, OcrData } from "@/types";
import { normalizeExpenseCategory, TRANSACTION_CATEGORIES } from "@/lib/utils";
import { cgncAccounts, categoryToCompte, expenseNoteCategoryToCompte } from "@/lib/cgnc-accounts";
import { computePurchaseAmounts, computePurchaseAmountsFromHt, shouldBookConfirmedPurchase } from "@/lib/purchase-booking";
import { isValidAccountingAccountCode, normalizeAccountingSettings, type AccountingSettings } from "@/lib/accounting-settings";
import {
  supplierCreditNoteCounterpartAccount,
  type SupplierCreditNoteAdjustmentType,
} from "@/lib/accounting-engine";
import { finalizeSupplierCreditNote } from "@/lib/supplier-credit-note-booking-client";
import { evaluateInvoiceControls, highestInvoiceControlSeverity, type InvoiceControlCheck } from "@/lib/invoice-controls";
import { Upload, CheckCircle, X, Loader2, Camera, FileText, Eye, Download, Inbox, Mail, RefreshCw, Search, FolderOpen, Clipboard, CalendarDays, AlertCircle, ShieldCheck, Clock3, Building2, Pencil, LayoutGrid, Rows3, ArrowUp, ArrowDown, ChevronLeft, ChevronRight, ChevronDown, Plus, Trash2, Maximize2, Minimize2 } from "lucide-react";
import toast from "react-hot-toast";
import { useAccountOwnerId } from "@/hooks/useAccountOwner";
import { useGlobalPeriod } from "@/hooks/useGlobalPeriod";
import { normalizeDocumentType } from "@/lib/document-classification";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(n: number) {
  return Math.abs(n).toLocaleString("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDate(d: string) {
  try { return new Date(d).toLocaleDateString("fr-MA", { day: "2-digit", month: "2-digit", year: "numeric" }); }
  catch { return d; }
}

function addDays(date: string | null | undefined, days: number) {
  if (!date) return "";
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return "";
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function computeAmounts(ocr: OcrData) {
  const amounts = computePurchaseAmounts({
    amount: ocr.amount ?? ocr.amount_ttc ?? 0,
    discount_amount: ocr.discount_amount ?? 0,
    commercial_discount_amount: ocr.commercial_discount_amount,
    settlement_discount_amount: ocr.settlement_discount_amount,
    amount_ht: ocr.amount_ht,
    tva_amount: ocr.tva_amount ?? ocr.tax_amount ?? 0,
    tva_rate: ocr.tva_rate ?? 0,
  });
  return {
    ht: amounts.totalHt,
    grossHt: amounts.grossHt,
    tva: amounts.tvaAmount,
    remise: amounts.discountAmount,
    commercialDiscount: amounts.commercialDiscountAmount,
    settlementDiscount: amounts.settlementDiscountAmount,
    ttc: amounts.totalTtc,
  };
}

// The invoice review field is gross HT; persisted `amount` remains net TTC.
function computeReviewAmounts(form: CardForm, ttcInput: boolean) {
  const enteredAmount = Number(form.amount || 0);
  const commercialDiscount = Number(form.commercial_discount_amount || 0);
  const settlementDiscount = Number(form.settlement_discount_amount || 0);
  const tvaRate = Number(form.tva_rate || 0);
  if (ttcInput) return computePurchaseAmounts({
    amount: enteredAmount,
    commercial_discount_amount: commercialDiscount,
    settlement_discount_amount: settlementDiscount,
    tva_rate: tvaRate,
  });

  return computePurchaseAmountsFromHt({
    amountHt: enteredAmount,
    tvaRate,
    commercialDiscountAmount: commercialDiscount,
    settlementDiscountAmount: settlementDiscount,
  });
}

function matchesInvoiceSearch(receipt: Receipt, query: string) {
  if (!query) return true;
  const ocr = receipt.ocr_data;
  const searchable = [
    receipt.file_name,
    ocr.vendor_name,
    ocr.vendor,
    ocr.receipt_number,
    ocr.invoice_number,
    ocr.description,
    ocr.supplier_ice,
    ocr.supplier_if,
    ocr.date,
    ocr.due_date,
    ocr.amount,
    ocr.amount_ttc,
  ]
    .filter((value) => value !== null && value !== undefined && value !== "")
    .join(" ")
    .toLocaleLowerCase("fr");
  return searchable.includes(query);
}

function invoiceSource(receipt: Receipt) {
  // Reclassified documents may only retain the provider in the email import key.
  const provider = receipt.ocr_data.email_provider ?? receipt.email_message_id?.split(":", 2)[1];
  return provider === "gmail"
    ? "Gmail"
    : provider === "outlook"
      ? "Outlook"
      : provider === "inbound"
        ? "Email reçu"
        : "Import manuel";
}

function matchesInvoiceFilters(receipt: Receipt, query: string, source: string, dateFrom: string, dateTo: string) {
  if (!matchesInvoiceSearch(receipt, query)) return false;
  if (source !== "all" && invoiceSource(receipt) !== source) return false;
  const invoiceDate = receipt.ocr_data.date ?? receipt.created_at.slice(0, 10);
  if (dateFrom && invoiceDate < dateFrom) return false;
  if (dateTo && invoiceDate > dateTo) return false;
  return true;
}

const ALL_CATS = TRANSACTION_CATEGORIES.expense;
const TVA_OPTIONS = [
  { label: "Aucune TVA", value: "" },
  { label: "7%", value: "7" },
  { label: "10%", value: "10" },
  { label: "14%", value: "14" },
  { label: "20%", value: "20" },
];
const SUPPLIER_CREDIT_NOTE_TYPES: Array<{ value: SupplierCreditNoteAdjustmentType; label: string }> = [
  { value: "commercial_reduction", label: "Remise, rabais ou ristourne hors facture" },
  { value: "purchase_return", label: "Retour de marchandise" },
  { value: "invoice_correction", label: "Correction de facturation" },
  { value: "partial_cancellation", label: "Annulation partielle" },
  { value: "settlement_discount", label: "Escompte de règlement" },
  { value: "other", label: "Autre correction" },
];

type Tab = "pending" | "matched" | "suppliers" | "ignored";

interface ReceiptWithUrl extends Receipt { signedUrl?: string; }

interface CardForm {
  supplier: string;
  amount: string;
  commercial_discount_type: string;
  commercial_discount_amount: string;
  settlement_discount_amount: string;
  category: string;
  description: string;
  date: string;
  due_date: string;
  tva_rate: string;
  compte_comptable: string;
  credit_note_adjustment_type: SupplierCreditNoteAdjustmentType;
  linked_purchase_receipt_id: string;
}

interface OriginalPurchaseOption {
  id: string;
  reference: string;
  supplier: string;
  date: string;
  account: string;
}

interface UploadingFile {
  tempId: string;
  name: string;
  state: "uploading" | "processing" | "done" | "error";
  error?: string;
}



function initForm(ocr: OcrData, expenseNotes = false, accountingSettings?: AccountingSettings): CardForm {
  const isSupplierCreditNote = !expenseNotes && ocr.document_type === "avoir";
  const vendor = ocr.vendor_name ?? ocr.vendor ?? "";
  const desc = ocr.description ?? "";
  const signedAmt = typeof ocr.amount === "number"
    ? String(ocr.amount)
    : ocr.type === "expense" && ocr.amount != null
      ? String(-Math.abs(ocr.amount))
      : String(ocr.amount ?? "");
  const grossHt = ocr.amount_ht ?? computeAmounts(ocr).grossHt;
  const reviewAmount = expenseNotes || ocr.document_type === "avoir" ? signedAmt : grossHt > 0
    ? String(signedAmt.startsWith("-") ? -grossHt : grossHt)
    : signedAmt;
  const category = expenseNotes ? normalizeExpenseCategory(ocr.category) : ocr.category ?? "Achats";
  const categoryAccount = expenseNotes
    ? expenseNoteCategoryToCompte[category] ?? ""
    : accountingSettings?.expenseCategoryAccounts[category] ?? categoryToCompte[category] ?? accountingSettings?.expenseCategoryAccounts.__default ?? "";
  const compte = expenseNotes && ocr.compte === "6111" ? categoryAccount : ocr.compte ?? categoryAccount;
  const tvaRate = ocr.tva_rate ?? (!expenseNotes && ocr.amount != null ? 20 : null);
  const invoiceDate = ocr.date ?? "";
  const descriptionLower = String(ocr.description ?? "").toLocaleLowerCase("fr");
  const inferredCreditNoteType: SupplierCreditNoteAdjustmentType = ocr.credit_note_adjustment_type
    ?? (descriptionLower.includes("escompte")
      ? "settlement_discount"
      : descriptionLower.includes("retour")
        ? "purchase_return"
        : descriptionLower.includes("annul")
          ? "partial_cancellation"
          : descriptionLower.includes("erreur") || descriptionLower.includes("correct")
            ? "invoice_correction"
            : "commercial_reduction");
  return {
    supplier: vendor,
    amount: reviewAmount,
    commercial_discount_type: ocr.discount_type && ocr.discount_type !== "escompte" && ocr.discount_type !== "none" ? ocr.discount_type : "remise_commerciale",
    commercial_discount_amount: isSupplierCreditNote ? "" : String(ocr.commercial_discount_amount ?? (ocr.discount_type === "escompte" ? "" : ocr.discount_amount ?? "")),
    settlement_discount_amount: isSupplierCreditNote ? "" : String(ocr.settlement_discount_amount ?? (ocr.discount_type === "escompte" ? ocr.discount_amount ?? "" : "")),
    category,
    description: vendor ? (desc ? `${vendor} — ${desc}` : vendor) : desc,
    date: invoiceDate,
    due_date: ocr.due_date ?? (expenseNotes ? "" : addDays(invoiceDate, 60)),
    tva_rate: String(tvaRate ?? ""),
    compte_comptable: compte,
    credit_note_adjustment_type: inferredCreditNoteType,
    linked_purchase_receipt_id: ocr.linked_purchase_receipt_id ?? "",
  };
}

const sessionLocalUrls: Record<string, string> = {};
const invoiceStatusText = "text-[10px] font-semibold underline underline-offset-2";

function ConfidenceBadge({ confidence, overallConfidence }: { confidence?: number | null; overallConfidence?: string | null }) {
  const level = overallConfidence
    ?? (confidence == null ? null : confidence >= 0.8 ? "high" : confidence >= 0.5 ? "medium" : "low");
  if (!level || level === "high") return null;
  if (level === "medium")
    return <span className={`${invoiceStatusText} text-[#92400E]`}>Vérifiez manuellement les informations du document</span>;
  return <span className={`${invoiceStatusText} text-[#991B1B]`}>Renseignez manuellement les informations du document</span>;
}

const sourceBadgeIcons = {
  Gmail: GmailLogo,
  Outlook: OutlookLogo,
  "Email reçu": Mail,
  "Import manuel": Upload,
};
const manualImportLabel = "Importé depuis votre ordinateur";

function SourceBadge({ receipt, expenseNotes = false }: { receipt: Receipt; expenseNotes?: boolean }) {
  const source = invoiceSource(receipt);
  if (expenseNotes && source !== "Gmail" && source !== "Outlook") return null;

  const Icon = sourceBadgeIcons[source];
  return (
    <span className="table-status-badge table-status-badge--compact shrink-0">
      <span className="inline-flex items-center gap-1">
        <Icon size={10} aria-hidden="true" />
        {source === "Import manuel" ? manualImportLabel : source}
      </span>
    </span>
  );
}

function ControlBadge({ checks }: { checks?: InvoiceControlCheck[] }) {
  const availableChecks = checks ?? [];
  const severity = highestInvoiceControlSeverity(availableChecks);
  const relevantChecks = availableChecks.filter(check => check.severity === severity && check.code !== "automatic_checks_complete");
  const primaryCheck = relevantChecks[0];
  const details = relevantChecks.map(check => `${check.title} : ${check.message}`).join("\n");
  const extraCount = Math.max(0, relevantChecks.length - 1);
  if (severity === "critical" || severity === "warning") {
    const label = severity === "critical"
      ? `Anomalie : ${primaryCheck?.title ?? "contrôle bloquant"}`
      : `À vérifier : ${primaryCheck?.title ?? "informations incomplètes"}`;
    return (
      <span title={details} className={`${invoiceStatusText} max-w-[260px] text-amber-800`}>
        {label}{extraCount > 0 && ` +${extraCount}`}
      </span>
    );
  }
  return <span className={`${invoiceStatusText} text-emerald-700`}>Contrôlé</span>;
}

function ApprovalBadge({ status }: { status?: Receipt["approval_status"] }) {
  if (!status || status === "not_requested") return null;
  const style = status === "approved"
    ? "text-emerald-700"
    : status === "rejected"
      ? "text-red-700"
      : "text-blue-700";
  const label = status === "approved" ? "Validée" : status === "rejected" ? "Refusée" : "Validation en attente";
  return <span className={`${invoiceStatusText} ${style}`}>{label}</span>;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

type InboxWorkspace = "purchases" | "expenses";

export default function InboxPage({
  dossierId,
  inboxEmail,
  workspace = "purchases",
}: {
  dossierId?: string;
  inboxEmail?: string | null;
  workspace?: InboxWorkspace;
} = {}) {
  const isExpenseNotes = workspace === "expenses";
  const searchParams = useSearchParams();
  const requestedSupplier = searchParams.get("supplier");
  const requestedTab = searchParams.get("tab");
  const requestedView = searchParams.get("view");
  const requestedDocument = searchParams.get("document_id");
  const requestedAction = searchParams.get("action");
  const requestedTransaction = searchParams.get("transaction_id");
  const ownerId = useAccountOwnerId();
  const { period: globalPeriod } = useGlobalPeriod();
  const supabase = createClient();
  const router = useRouter();
  const [userId, setUserId] = useState("");
  const [receipts, setReceipts] = useState<ReceiptWithUrl[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [tab, setTab] = useWorkspaceState<Tab>("purchases.tab", "pending");
  useEffect(() => {
    if (isExpenseNotes) return;
    if (requestedView === "pending" || requestedView === "matched" || requestedView === "ignored" || requestedView === "suppliers") {
      setTab(requestedView);
    } else if (requestedSupplier || requestedTab === "suppliers") {
      setTab("suppliers");
    }
  }, [isExpenseNotes, requestedSupplier, requestedTab, requestedView, setTab]);

  function selectTab(nextTab: Tab) {
    setTab(nextTab);
    if (isExpenseNotes || dossierId) return;
    const url = new URL(window.location.href);
    url.searchParams.set("view", nextTab);
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }
  const [invoiceSearch, setInvoiceSearch] = useWorkspaceState("purchases.invoiceSearch", "");
  const [invoiceSourceFilter, setInvoiceSourceFilter] = useWorkspaceState("purchases.invoiceSourceFilter", "all");
  const [invoiceDateFrom, setInvoiceDateFrom] = useWorkspaceState("purchases.invoiceDateFrom", "");
  const [invoiceDateTo, setInvoiceDateTo] = useWorkspaceState("purchases.invoiceDateTo", "");
  const [pendingInvoiceSearch, setPendingInvoiceSearch] = useWorkspaceState("purchases.pendingInvoiceSearch", "");
  const [pendingInvoiceSourceFilter, setPendingInvoiceSourceFilter] = useWorkspaceState("purchases.pendingInvoiceSourceFilter", "all");
  const [pendingInvoiceDateFrom, setPendingInvoiceDateFrom] = useWorkspaceState("purchases.pendingInvoiceDateFrom", "");
  const [pendingInvoiceDateTo, setPendingInvoiceDateTo] = useWorkspaceState("purchases.pendingInvoiceDateTo", "");
  const [ignoredInvoiceSearch, setIgnoredInvoiceSearch] = useWorkspaceState("purchases.ignoredInvoiceSearch", "");
  const [ignoredInvoiceSourceFilter, setIgnoredInvoiceSourceFilter] = useWorkspaceState("purchases.ignoredInvoiceSourceFilter", "all");
  const [ignoredInvoiceDateFrom, setIgnoredInvoiceDateFrom] = useWorkspaceState("purchases.ignoredInvoiceDateFrom", "");
  const [ignoredInvoiceDateTo, setIgnoredInvoiceDateTo] = useWorkspaceState("purchases.ignoredInvoiceDateTo", "");
  const [forms, setForms] = useWorkspaceState<Record<string, CardForm>>("purchases.forms", {});
  const [accountingSettings, setAccountingSettings] = useState(() => normalizeAccountingSettings(null));
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [savingEdits, setSavingEdits] = useState<Set<string>>(new Set());
  const [dirtyReceipts, setDirtyReceipts] = useWorkspaceState<Set<string>>("purchases.dirtyReceipts", new Set());
  useWorkspaceDirty("purchase-edits", dirtyReceipts.size > 0);
  const [, setDismissing] = useState<Set<string>>(new Set());
  const [deletingReceiptId, setDeletingReceiptId] = useState<string | null>(null);
  const [uploadingFiles, setUploadingFiles] = useState<UploadingFile[]>([]);
  const [previewReceipt, setPreviewReceipt] = useWorkspaceState<ReceiptWithUrl | null>("purchases.previewReceipt", null);
  const [pendingTransactionLink, setPendingTransactionLink] = useState(requestedTransaction);
  const autoOpenedDocumentRef = useRef<string | null>(null);
  useEffect(() => { autoOpenedDocumentRef.current = null; }, [requestedDocument]);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const requestedUploadOpenedRef = useRef(false);

  const load = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    setUserId(ownerId);
    const receiptsQuery = supabase
      .from("receipts")
      .select("*")
      .in("document_area", visibleDocumentAreas(workspace))
      .order("created_at", { ascending: false });
    const accountingSettingsQuery = dossierId
      ? supabase.from("dossiers").select("accounting_settings").eq("id", dossierId).maybeSingle()
      : supabase.from("companies").select("accounting_settings").eq("user_id", ownerId).maybeSingle();
    const [{ data }, { data: settingsRow }] = await Promise.all([
      dossierId
        ? receiptsQuery.eq("dossier_id", dossierId)
        : receiptsQuery.eq("user_id", ownerId).is("dossier_id", null),
      accountingSettingsQuery,
    ]);
    const resolvedAccountingSettings = normalizeAccountingSettings(settingsRow?.accounting_settings);
    setAccountingSettings(resolvedAccountingSettings);
    const list: Receipt[] = data ?? [];
    const storagePaths = [...new Set(list.flatMap((receipt) => receipt.storage_path ? [receipt.storage_path] : []))];
    const { data: signedUrlRows } = storagePaths.length
      ? await supabase.storage.from("receipts").createSignedUrls(storagePaths, 60 * 60)
      : { data: [] };
    const signedUrls = new Map(
      (signedUrlRows ?? []).flatMap((row) => row.path && row.signedUrl ? [[row.path, row.signedUrl] as const] : []),
    );
    const withUrls: ReceiptWithUrl[] = list.map((r) => {
      const signedUrl = r.storage_path ? signedUrls.get(r.storage_path) : undefined;
      return {
        ...r,
        control_status: r.control_status ?? (r.status === "matched" ? "recorded" : "review"),
        approval_status: r.approval_status ?? "not_requested",
        control_checks: evaluateInvoiceControls(
          r.ocr_data,
          list.filter(item => item.id !== r.id && String(item.created_at ?? "") < String(r.created_at ?? "")),
        ),
        signedUrl: sessionLocalUrls[r.id] ?? signedUrl,
      };
    });
    setReceipts(withUrls);
    setForms((prev) => {
      const next = { ...prev };
      withUrls.filter((r) => r.status === "pending").forEach((r) => {
        if (!next[r.id]) next[r.id] = initForm(r.ocr_data, isExpenseNotes, resolvedAccountingSettings);
      });
      return next;
    });


    setLoading(false);
  }, [dossierId, workspace]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const handler = (event: Event) => {
      const section = (event as CustomEvent<{ section?: string }>).detail?.section;
      if (section === (isExpenseNotes ? "expense_notes" : "purchases")) void load();
    };
    document.addEventListener("mohasib:document-uploaded", handler);
    return () => document.removeEventListener("mohasib:document-uploaded", handler);
  }, [isExpenseNotes, load]);

  useEffect(() => {
    const requestedSearch = new URLSearchParams(window.location.search).get("search");
    if (requestedSearch) setInvoiceSearch(requestedSearch);
  }, []);

  const [appliedPeriod, setAppliedPeriod] = useWorkspaceState("purchases.appliedPeriod", "");
  useEffect(() => {
    const periodKey = `${globalPeriod.start}:${globalPeriod.end}`;
    if (appliedPeriod === periodKey) return;
    setInvoiceDateFrom(globalPeriod.start);
    setInvoiceDateTo(globalPeriod.end);
    setIgnoredInvoiceDateFrom(globalPeriod.start);
    setIgnoredInvoiceDateTo(globalPeriod.end);
    setAppliedPeriod(periodKey);
  }, [globalPeriod.start, globalPeriod.end, appliedPeriod, setAppliedPeriod, setIgnoredInvoiceDateFrom, setIgnoredInvoiceDateTo, setInvoiceDateFrom, setInvoiceDateTo]);

  useEffect(() => {
    if (loading || previewReceipt) return;
    const documentId = requestedDocument;
    if (!documentId || autoOpenedDocumentRef.current === documentId) return;
    const receipt = receipts.find(item => item.id === documentId);
    if (!receipt) return;
    autoOpenedDocumentRef.current = documentId;
    setTab(receipt.status === "matched" ? "matched" : receipt.status === "ignored" ? "ignored" : "pending");
    setPreviewReceipt(receipt);
  }, [loading, previewReceipt, receipts, requestedDocument, setPreviewReceipt, setTab]);

  function closePreview() {
    setPreviewReceipt(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has("document_id")) {
      url.searchParams.delete("document_id");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
  }

  useEffect(() => {
    const handler = () => fileInputRef.current?.click();
    document.addEventListener("inbox-upload", handler);
    return () => document.removeEventListener("inbox-upload", handler);
  }, []);

  useEffect(() => {
    if (!isExpenseNotes || requestedAction !== "upload" || requestedUploadOpenedRef.current) return;
    requestedUploadOpenedRef.current = true;
    setTab("pending");
    fileInputRef.current?.click();
    const url = new URL(window.location.href);
    url.searchParams.delete("action");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [isExpenseNotes, requestedAction, setTab]);

  useEffect(() => {
    if (!previewReceipt) return;
    const updated = receipts.find((r) => r.id === previewReceipt.id);
    if (updated) setPreviewReceipt(updated);
  }, [receipts]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Upload ────────────────────────────────────────────────────────────────

  async function handleFiles(files: FileList | File[]) {
    const arr = Array.from(files);
    for (const file of arr) {
      const tempId = crypto.randomUUID();
      const objectUrl = URL.createObjectURL(file);
      setUploadingFiles((prev) => [...prev, { tempId, name: file.name, state: "uploading" }]);
      try {
        setUploadingFiles((prev) => prev.map((f) => f.tempId === tempId ? { ...f, state: "processing" } : f));
        const fd = new FormData();
        fd.append("file", file);
        if (dossierId) fd.append("dossier_id", dossierId);
        const endpoint = isExpenseNotes ? "/api/ocr/expense-notes" : "/api/ocr/purchases";
        const res = await fetch(endpoint, { method: "POST", body: fd });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Erreur");
        if (json.quarantined) {
          URL.revokeObjectURL(objectUrl);
          toast(json.message ?? "Document signalé et ajouté à À faire ensuite.", { icon: "🗂️" });
        }
        if (json.receipt?.id) {
          if (!json.quarantined) sessionLocalUrls[json.receipt.id] = objectUrl;
          if (!json.quarantined && isExpenseNotes && pendingTransactionLink) {
            const { error: linkError } = await supabase
              .from("receipts")
              .update({ transaction_id: pendingTransactionLink })
              .eq("id", json.receipt.id);
            if (linkError) throw new Error("Le justificatif a été importé mais n’a pas pu être rattaché au mouvement bancaire.");
          }
        }
        setUploadingFiles((prev) => prev.map((f) => f.tempId === tempId ? { ...f, state: "done" } : f));
        await load();
        setTab("pending");
        setTimeout(() => setUploadingFiles((prev) => prev.filter((f) => f.tempId !== tempId)), 1200);
      } catch (err: any) {
        setUploadingFiles((prev) => prev.map((f) => f.tempId === tempId ? { ...f, state: "error", error: err.message } : f));
        setTimeout(() => setUploadingFiles((prev) => prev.filter((f) => f.tempId !== tempId)), 4000);
      }
    }
    if (pendingTransactionLink) {
      setPendingTransactionLink(null);
      const url = new URL(window.location.href);
      url.searchParams.delete("transaction_id");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
  }

  // ── Confirm / Ignore ──────────────────────────────────────────────────────

  async function handleEmailSync() {
    setSyncing(true);
    try {
      const res = await fetch("/api/email/sync", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Erreur de synchronisation");
      if (json.imported > 0) {
        toast.success(`${json.imported} document(s) importé(s)`);
        await load();
      } else if (json.not_connected) {
        toast("Connectez votre email dans Accueil → Intégrations", { icon: <Mail size={16} aria-hidden="true" /> });
        router.push(WORKSPACE_INTEGRATIONS_PATH);
      } else if (json.errors?.length) {
        toast.error(json.errors.join(" "), { duration: 5000 });
      } else {
        toast(
          `${json.messagesScanned ?? 0} email(s) vérifié(s), `
          + `${json.attachmentsFound ?? 0} pièce(s) jointe(s), `
          + `${json.skipped ?? 0} déjà importée(s), `
          + `${json.failed ?? 0} échec(s).`,
          { duration: 6000 },
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erreur de synchronisation");
    } finally {
      setSyncing(false);
    }
  }

  async function confirmReceipt(id: string) {
    const receipt = receipts.find((r) => r.id === id);
    const form = forms[id];
    if (!form || !receipt) return;
    if (receipt.approval_status === "pending") {
      toast.error("Cette facture attend encore la validation de la personne désignée.");
      return;
    }
    if (receipt.approval_status === "rejected") {
      toast.error("Cette facture a été refusée. Corrigez-la ou demandez une nouvelle validation.");
      return;
    }
    setSaving((s) => new Set([...s, id]));

    const isAvoir = !isExpenseNotes && (receipt.ocr_data as any).document_type === "avoir";

    if (isAvoir) {
      const amounts = computeReviewAmounts(form, true);
      const ht = amounts.totalHt;
      const tva = amounts.tvaAmount;
      const ttc = amounts.totalTtc;
      if (ttc <= 0) {
        toast.error("Le montant de l’avoir doit être supérieur à zéro.");
        setSaving((current) => { const next = new Set(current); next.delete(id); return next; });
        return;
      }
      if (!isValidAccountingAccountCode(form.compte_comptable, [2, 6])) {
        toast.error("Sélectionnez le compte d’achat ou d’immobilisation de la facture d’origine.");
        setSaving((current) => { const next = new Set(current); next.delete(id); return next; });
        return;
      }
      const year = new Date().getFullYear();
      const { data: lastAv } = await supabase
        .from("avoirs_fournisseurs")
        .select("numero_interne")
        .eq("user_id", userId)
        .ilike("numero_interne", `AV-FOURN-${year}-%`)
        .order("created_at", { ascending: false })
        .limit(1);
      const lastNum = lastAv?.[0]
        ? parseInt(lastAv[0].numero_interne.split("-").pop() ?? "0", 10) : 0;
      const numero = `AV-FOURN-${year}-${String(lastNum + 1).padStart(4, "0")}`;

      const creditNoteValues = {
        user_id: userId,
        ...(dossierId ? { dossier_id: dossierId } : {}),
        numero_interne: numero,
        fournisseur: form.supplier || receipt.ocr_data.vendor_name || receipt.ocr_data.vendor || form.description || "Fournisseur",
        ref_fournisseur: receipt.ocr_data.receipt_number ?? null,
        date: form.date,
        montant_ht: ht,
        tva_rate: Number(form.tva_rate || 0),
        tva_amount: tva,
        total: ttc,
        motif: form.description || "Avoir fournisseur",
        compte_comptable: accountingSettings?.supplierAccount || "4411",
        statut: "brouillon",
        adjustment_type: form.credit_note_adjustment_type,
        original_purchase_account: form.compte_comptable,
        linked_receipt_id: form.linked_purchase_receipt_id || null,
        source_receipt_id: receipt.id,
      };

      const { data: existingCreditNote } = await supabase
        .from("avoirs_fournisseurs")
        .select("id, statut, numero_interne")
        .eq("source_receipt_id", receipt.id)
        .maybeSingle();
      const creditNoteResult = existingCreditNote?.statut === "comptabilise"
        ? { data: { id: existingCreditNote.id }, error: null }
        : existingCreditNote
        ? await supabase
          .from("avoirs_fournisseurs")
          .update({ ...creditNoteValues, numero_interne: existingCreditNote.numero_interne })
          .eq("id", existingCreditNote.id)
          .select("id")
          .single()
        : await supabase
          .from("avoirs_fournisseurs")
          .insert(creditNoteValues)
          .select("id")
          .single();
      const bookedNumber = existingCreditNote?.numero_interne ?? numero;

      if (creditNoteResult.error || !creditNoteResult.data) {
        toast.error("Erreur lors de l'enregistrement");
        setSaving((current) => { const next = new Set(current); next.delete(id); return next; });
        return;
      }

      try {
        await finalizeSupplierCreditNote(creditNoteResult.data.id, dossierId);
      } catch (bookingError) {
        toast.error(`${bookingError instanceof Error ? bookingError.message : "Échec de la comptabilisation"}. L’avoir reste en brouillon.`);
        setSaving((current) => { const next = new Set(current); next.delete(id); return next; });
        return;
      }

      const { error: receiptUpdateError } = await supabase.from("receipts").update({
        status: "matched",
        ocr_data: {
          ...receipt.ocr_data,
          vendor_name: form.supplier.trim() || null,
          vendor: form.supplier.trim() || null,
          amount: ttc,
          amount_ttc: ttc,
          amount_ht: ht,
          tva_amount: tva,
          tva_rate: Number(form.tva_rate || 0),
          compte: form.compte_comptable,
          credit_note_adjustment_type: form.credit_note_adjustment_type,
          linked_purchase_receipt_id: form.linked_purchase_receipt_id || null,
        },
      }).eq("id", id);
      if (receiptUpdateError) {
        toast.error("L’avoir est comptabilisé, mais le document n’a pas pu être marqué comme traité.");
        setSaving((current) => { const next = new Set(current); next.delete(id); return next; });
        await load();
        return;
      }
      setSaving((current) => { const next = new Set(current); next.delete(id); return next; });
      advanceReviewAfterAction(id);
      dismissCard(id);
      toast.success(`Avoir fournisseur ${bookedNumber} comptabilisé !`);
      return;
    }

    const amt = parseFloat(form.amount);
    if (isNaN(amt)) {
      toast.error("Montant invalide");
      setSaving((s) => { s.delete(id); return new Set(s); });
      return;
    }
    const tvaRate = form.tva_rate ? parseFloat(form.tva_rate) : 0;
    const commercialDiscountAmount = form.commercial_discount_amount ? parseFloat(form.commercial_discount_amount) : 0;
    const settlementDiscountAmount = form.settlement_discount_amount ? parseFloat(form.settlement_discount_amount) : 0;
    if (![commercialDiscountAmount, settlementDiscountAmount].every(value => Number.isFinite(value) && value >= 0)) {
      toast.error("Réduction ou escompte invalide");
      setSaving((s) => { s.delete(id); return new Set(s); });
      return;
    }
    if (isExpenseNotes && !form.compte_comptable) {
      toast.error("Sélectionnez le compte comptable correspondant à la nature de la dépense.");
      setSaving((s) => { s.delete(id); return new Set(s); });
      return;
    }
    const confirmedAmounts = computeReviewAmounts(form, isExpenseNotes || isAvoir);
    if (confirmedAmounts.totalTtc <= 0) {
      toast.error("Le total TTC calculé doit être positif.");
      setSaving((s) => { s.delete(id); return new Set(s); });
      return;
    }
    const confirmedTtc = Math.sign(amt) * confirmedAmounts.totalTtc;
    const confirmedOcr = {
      ...receipt.ocr_data,
      vendor_name: form.supplier.trim() || null,
      vendor: form.supplier.trim() || null,
      amount: confirmedTtc,
      amount_ttc: confirmedAmounts.totalTtc,
      amount_ht: confirmedAmounts.grossHt,
      type: confirmedTtc >= 0 ? "income" : "expense",
      date: form.date,
      due_date: form.due_date || receipt.ocr_data.due_date || null,
      is_supplier_invoice: receipt.ocr_data.is_supplier_invoice ?? true,
      document_type: receipt.ocr_data.document_type ?? (isExpenseNotes ? "receipt" : "invoice"),
      category: form.category || receipt.ocr_data.category || null,
      description: form.description || receipt.ocr_data.description || null,
      tva_rate: tvaRate,
      tva_amount: confirmedAmounts.tvaAmount,
      discount_amount: confirmedAmounts.discountAmount,
      discount_type: settlementDiscountAmount > 0 && commercialDiscountAmount === 0 ? "escompte" : commercialDiscountAmount > 0 ? form.commercial_discount_type : "none",
      commercial_discount_amount: confirmedAmounts.commercialDiscountAmount,
      settlement_discount_amount: confirmedAmounts.settlementDiscountAmount,
      compte: form.compte_comptable || (receipt.ocr_data as any).compte || null,
    };
    const confirmedDocumentType = normalizeDocumentType(confirmedOcr.document_type);
    if (confirmedDocumentType === "unknown" || confirmedDocumentType === "other" || confirmedDocumentType === "bank_statement") {
      toast.error("Ce document reste signalé dans À faire ensuite tant que son type n’est pas confirmé.");
      setSaving((current) => { const next = new Set(current); next.delete(id); return next; });
      return;
    }
    confirmedOcr.document_type = confirmedDocumentType;
    const shouldBookPurchase = isExpenseNotes || shouldBookConfirmedPurchase(confirmedOcr);
    if (shouldBookPurchase) {
      const criticalChecks = evaluateInvoiceControls(
        confirmedOcr,
        receipts.filter(item => item.id !== id && item.created_at < receipt.created_at),
      ).filter(check => check.severity === "critical");
      if (criticalChecks.length) {
        toast.error(criticalChecks.map(check => check.message).join(" "), { duration: 5000 });
        setSaving((current) => { const next = new Set(current); next.delete(id); return next; });
        return;
      }
      const book = async (evidenceOverrideReason?: string) => {
        const response = await fetch("/api/accounting/book", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: "purchase", receiptId: id, dossierId, confirmedOcr, evidenceOverrideReason }),
        });
        return { response, result: await response.json().catch(() => ({})) };
      };
      let { response: bookingResponse, result: bookingResult } = await book();
      if (!bookingResponse.ok && bookingResult.overrideRequired) {
        const reason = window.prompt(bookingResult.error);
        if (reason && reason.trim().length >= 5 && reason.trim().length <= 500) {
          ({ response: bookingResponse, result: bookingResult } = await book(reason));
        }
      }
      if (!bookingResponse.ok) {
        toast.error(
          bookingResult.message
            ?? bookingResult.error
            ?? "La comptabilisation automatique a échoué.",
          { duration: 5000 },
        );
        setSaving((s) => { s.delete(id); return new Set(s); });
        return;
      }
    } else {
      const { error } = await supabase.from("receipts")
        .update({ ocr_data: confirmedOcr, status: "matched" })
        .eq("id", id);
      if (error) {
        toast.error("Erreur lors de la confirmation");
        setSaving((current) => { const next = new Set(current); next.delete(id); return next; });
        return;
      }
    }
    setSaving((s) => { s.delete(id); return new Set(s); });
    advanceReviewAfterAction(id);
    dismissCard(id);
    if (shouldBookPurchase) {
      toast.success(isExpenseNotes ? "Note de frais comptabilisée !" : "Facture fournisseur comptabilisée et ajoutée au suivi fournisseurs !");
    } else {
      toast.success(isExpenseNotes ? "Note de frais confirmée !" : "Facture fournisseur confirmée !");
    }
  }

  async function saveReceiptEdits(id: string) {
    const receipt = receipts.find((item) => item.id === id);
    const form = forms[id];
    if (!receipt || !form) return;

    const amount = Number.parseFloat(form.amount);
    if (!Number.isFinite(amount)) {
      toast.error("Montant invalide");
      return;
    }
    const tvaRate = form.tva_rate ? Number.parseFloat(form.tva_rate) : 0;
    const commercialDiscountAmount = form.commercial_discount_amount ? Number.parseFloat(form.commercial_discount_amount) : 0;
    const settlementDiscountAmount = form.settlement_discount_amount ? Number.parseFloat(form.settlement_discount_amount) : 0;
    if (![commercialDiscountAmount, settlementDiscountAmount].every(value => Number.isFinite(value) && value >= 0)) {
      toast.error("Réduction ou escompte invalide");
      return;
    }

    const amounts = computeReviewAmounts(form, isExpenseNotes || receipt.ocr_data.document_type === "avoir");
    if (amounts.totalTtc <= 0) {
      toast.error("Le total TTC calculé doit être positif.");
      return;
    }
    const savedTtc = Math.sign(amount) * amounts.totalTtc;
    const editedOcr: OcrData = {
      ...receipt.ocr_data,
      vendor_name: form.supplier.trim() || null,
      vendor: form.supplier.trim() || null,
      amount: savedTtc,
      amount_ttc: amounts.totalTtc,
      amount_ht: amounts.grossHt,
      type: savedTtc >= 0 ? "income" : "expense",
      date: form.date,
      due_date: form.due_date || receipt.ocr_data.due_date || null,
      is_supplier_invoice: receipt.ocr_data.is_supplier_invoice ?? true,
      category: form.category || receipt.ocr_data.category || null,
      description: form.description || receipt.ocr_data.description || null,
      tva_rate: tvaRate,
      tva_amount: amounts.tvaAmount,
      discount_amount: amounts.discountAmount,
      discount_type: settlementDiscountAmount > 0 && commercialDiscountAmount === 0 ? "escompte" : commercialDiscountAmount > 0 ? form.commercial_discount_type as OcrData["discount_type"] : "none",
      commercial_discount_amount: amounts.commercialDiscountAmount,
      settlement_discount_amount: amounts.settlementDiscountAmount,
      compte: form.compte_comptable || receipt.ocr_data.compte || null,
      credit_note_adjustment_type: form.credit_note_adjustment_type,
      linked_purchase_receipt_id: form.linked_purchase_receipt_id || null,
    };

    setSavingEdits((current) => new Set([...current, id]));
    const { error } = await supabase
      .from("receipts")
      .update({ ocr_data: editedOcr })
      .eq("id", id);
    setSavingEdits((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });

    if (error) {
      toast.error("Les modifications n’ont pas pu être enregistrées.");
      return;
    }

    setReceipts((current) => current.map((item) => item.id === id ? { ...item, ocr_data: editedOcr } : item));
    setDirtyReceipts((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    toast.success(`Modifications enregistrées — ${isExpenseNotes ? "la note de frais" : "la facture"} reste à traiter.`);
    advanceReviewAfterAction(id);
  }

  async function ignoreReceipt(id: string) {
    const { error } = await supabase.from("receipts").update({ status: "ignored" }).eq("id", id);
    if (error) {
      toast.error(`${isExpenseNotes ? "La note de frais" : "La facture"} n’a pas pu être ignorée.`);
      return;
    }
    advanceReviewAfterAction(id);
    dismissCard(id);
  }

  async function recoverReceipt(id: string) {
    await supabase.from("receipts").update({ status: "pending" }).eq("id", id);
    await load();
    setTab("pending");
  }

  async function deleteReceipt(receipt: ReceiptWithUrl) {
    if (deletingReceiptId || !window.confirm(`Supprimer définitivement « ${receipt.file_name ?? receipt.ocr_data.vendor_name ?? "Facture"} » et son fichier ?`)) return;
    setDeletingReceiptId(receipt.id);
    try {
      const response = await fetch(`/api/receipts/${receipt.id}`, { method: "DELETE" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? "Suppression impossible");
      setReceipts((current) => current.filter((item) => item.id !== receipt.id));
      setDirtyReceipts((current) => {
        const next = new Set(current);
        next.delete(receipt.id);
        return next;
      });
      if (sessionLocalUrls[receipt.id]) {
        URL.revokeObjectURL(sessionLocalUrls[receipt.id]);
        delete sessionLocalUrls[receipt.id];
      }
      if (previewReceipt?.id === receipt.id) closePreview();
      toast.success("Facture supprimée définitivement");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Suppression impossible");
    } finally {
      setDeletingReceiptId(null);
    }
  }

  function dismissCard(id: string) {
    setDismissing((s) => new Set([...s, id]));
    setTimeout(async () => {
      setDismissing((s) => { s.delete(id); return new Set(s); });
      await load();
    }, 320);
  }

  function updateForm(id: string, field: keyof CardForm, val: string) {
    setDirtyReceipts((current) => new Set([...current, id]));
    setForms((f) => {
      const updated = { ...f[id], [field]: val };
      if (field === "category") {
        updated.compte_comptable = isExpenseNotes
          ? expenseNoteCategoryToCompte[val] ?? f[id]?.compte_comptable ?? ""
          : accountingSettings.expenseCategoryAccounts[val] ?? accountingSettings.expenseCategoryAccounts.__default ?? f[id]?.compte_comptable ?? "";
      }
      return { ...f, [id]: updated };
    });
  }

  // ── Derived state ─────────────────────────────────────────────────────────

  const pending = receipts.filter((r) => r.status === "pending");
  const matched = receipts.filter((r) => r.status === "matched");
  const ignored = receipts.filter((r) => r.status === "ignored");
  const suppliers = supplierSummaries(receipts, isExpenseNotes);
  const originalPurchases: OriginalPurchaseOption[] = matched
    .filter(receipt => receipt.ocr_data.document_type !== "avoir")
    .map(receipt => {
      const ocr = receipt.ocr_data;
      const category = ocr.category ?? "Achats";
      return {
        id: receipt.id,
        reference: ocr.receipt_number ?? ocr.invoice_number ?? receipt.id.slice(0, 8),
        supplier: ocr.vendor_name ?? ocr.vendor ?? "Fournisseur",
        date: ocr.date ?? receipt.created_at.slice(0, 10),
        account: ocr.compte
          ?? accountingSettings.expenseCategoryAccounts[category]
          ?? accountingSettings.expenseCategoryAccounts.__default,
      };
    });
  const categoryOptions = Array.from(new Set([
    ...ALL_CATS,
    ...Object.keys(accountingSettings.expenseCategoryAccounts).filter(category => category !== "__default"),
  ]));
  const normalizedInvoiceSearch = invoiceSearch.trim().toLocaleLowerCase("fr");
  const normalizedPendingInvoiceSearch = pendingInvoiceSearch.trim().toLocaleLowerCase("fr");
  const normalizedIgnoredInvoiceSearch = ignoredInvoiceSearch.trim().toLocaleLowerCase("fr");
  const filteredPending = pending.filter((receipt) => matchesInvoiceFilters(receipt, normalizedPendingInvoiceSearch, pendingInvoiceSourceFilter, pendingInvoiceDateFrom, pendingInvoiceDateTo));
  const filteredMatched = matched.filter((receipt) => matchesInvoiceFilters(receipt, normalizedInvoiceSearch, invoiceSourceFilter, invoiceDateFrom, invoiceDateTo));
  const filteredIgnored = ignored.filter((receipt) => matchesInvoiceFilters(receipt, normalizedIgnoredInvoiceSearch, ignoredInvoiceSourceFilter, ignoredInvoiceDateFrom, ignoredInvoiceDateTo));
  const tabItems = tab === "pending" ? filteredPending : tab === "ignored" ? filteredIgnored : [];
  const activeInvoiceFilters = tab === "pending"
    ? {
        search: pendingInvoiceSearch,
        source: pendingInvoiceSourceFilter,
        dateFrom: pendingInvoiceDateFrom,
        dateTo: pendingInvoiceDateTo,
        setSearch: setPendingInvoiceSearch,
        setSource: setPendingInvoiceSourceFilter,
        setDateFrom: setPendingInvoiceDateFrom,
        setDateTo: setPendingInvoiceDateTo,
      }
    : tab === "ignored"
      ? {
          search: ignoredInvoiceSearch,
          source: ignoredInvoiceSourceFilter,
          dateFrom: ignoredInvoiceDateFrom,
          dateTo: ignoredInvoiceDateTo,
          setSearch: setIgnoredInvoiceSearch,
          setSource: setIgnoredInvoiceSourceFilter,
          setDateFrom: setIgnoredInvoiceDateFrom,
          setDateTo: setIgnoredInvoiceDateTo,
        }
      : {
          search: invoiceSearch,
          source: invoiceSourceFilter,
          dateFrom: invoiceDateFrom,
          dateTo: invoiceDateTo,
          setSearch: setInvoiceSearch,
          setSource: setInvoiceSourceFilter,
          setDateFrom: setInvoiceDateFrom,
          setDateTo: setInvoiceDateTo,
        };
  const hasActiveInvoiceFilters = Boolean(activeInvoiceFilters.search.trim() || activeInvoiceFilters.source !== "all" || activeInvoiceFilters.dateFrom || activeInvoiceFilters.dateTo);
  const reviewReceipts = previewReceipt?.status === "pending" && !filteredPending.some((receipt) => receipt.id === previewReceipt.id)
    ? [previewReceipt, ...filteredPending]
    : filteredPending;
  const previewPendingIndex = previewReceipt ? reviewReceipts.findIndex((receipt) => receipt.id === previewReceipt.id) : -1;

  function moveReview(direction: -1 | 1) {
    if (previewPendingIndex < 0) return;
    const adjacentReceipt = reviewReceipts[previewPendingIndex + direction];
    if (adjacentReceipt) setPreviewReceipt(adjacentReceipt);
  }

  function advanceReviewAfterAction(id: string) {
    if (previewReceipt?.id !== id) return;
    const currentIndex = reviewReceipts.findIndex((receipt) => receipt.id === id);
    const nextReceipt = currentIndex >= 0
      ? reviewReceipts[currentIndex + 1] ?? reviewReceipts.find((receipt) => receipt.id !== id)
      : undefined;
    if (nextReceipt) {
      setPreviewReceipt(nextReceipt);
    } else {
      closePreview();
    }
  }

  return (
    <div>

      {/* ─── Page header ─────────────────────────────────────────────────── */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="page-title-icon flex h-9 w-9 flex-shrink-0 items-center justify-center">
            {isExpenseNotes
              ? <NAVIGATION_ICONS.receipts size={18} />
              : <NAVIGATION_ICONS.purchases size={18} />}
          </div>
          <div>
            <h1 className="text-[18px] font-medium leading-none text-[#1A1A2E]">{isExpenseNotes ? "Notes de frais" : "Achats"}</h1>
            <p className="mt-0.5 text-[11px] text-[#9CA3AF]">
              {isExpenseNotes ? "Justificatifs de dépenses — importez, vérifiez et confirmez" : "Factures fournisseurs — importez, vérifiez et confirmez"}
            </p>
          </div>
        </div>

        {tab === "pending" && !isExpenseNotes && (
          <div className="flex flex-wrap items-center gap-2 sm:flex-shrink-0 sm:justify-end">
            <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple className="hidden"
              onChange={(e) => { if (e.target.files?.length) { handleFiles(e.target.files); e.target.value = ""; } }} />
            <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden"
              onChange={(e) => { if (e.target.files?.length) { handleFiles(e.target.files); e.target.value = ""; } }} />
            {!dossierId && !isExpenseNotes && (
              <button data-permission="document:create" onClick={handleEmailSync} disabled={syncing}
                className="workspace-action-filled flex items-center whitespace-nowrap font-medium disabled:opacity-50">
                <RefreshCw size={13} className={syncing ? "animate-spin" : ""} />
                {syncing ? "Importation…" : "Importer depuis mes emails"}
              </button>
            )}
            <button id="supplier-invoice-upload" data-permission="document:create" onClick={() => fileInputRef.current?.click()} className="btn workspace-action-outlined">
              <Upload size={13} /> Importer
            </button>
            <button data-permission="document:create" onClick={() => cameraInputRef.current?.click()} className="btn btn-outline lg:hidden">
              <Camera size={13} /> Prendre une photo
            </button>
          </div>
        )}
      </div>

      {/* ─── Section tabs ────────────────────────────────────────────────── */}
      <div className="tabs mb-5 overflow-x-auto">
        {([
          ["pending", "À traiter", pending.length],
          ["matched", "Traités", matched.length],
          ...(!isExpenseNotes ? [["suppliers", "Fournisseurs", suppliers.length] as const] : []),
          ["ignored", "Ignorés", ignored.length],
        ] as const).map(([key, label, count]) => (
          <button key={key} onClick={() => selectTab(key)}
            className={`tab flex flex-shrink-0 items-center whitespace-nowrap ${tab === key ? "active" : ""}`}>
            {label}
            {count > 0 && (
              <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                tab === key ? "bg-[rgba(13,21,38,0.08)] text-[#0D1526]" : "bg-[#F3F4F6] text-[#9CA3AF]"
              }`}>{count}</span>
            )}
          </button>
        ))}
      </div>

      {/* Each document section keeps its own search and filter bar. */}
      {tab !== "suppliers" && (
        <div className="mb-4 flex flex-col gap-2.5 border-y border-black/[0.07] py-2.5 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1 lg:max-w-[320px]">
            <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8B929D]" />
            <input
              type="search"
              name={`purchase-${tab}-search`}
              autoComplete="off"
              aria-label={isExpenseNotes ? "Rechercher une note de frais" : "Rechercher une facture d’achat"}
              value={activeInvoiceFilters.search}
              onChange={(event) => activeInvoiceFilters.setSearch(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Escape") activeInvoiceFilters.setSearch(""); }}
              placeholder={isExpenseNotes ? "Commerçant ou n° de document…" : "Fournisseur ou n° de document…"}
              className="h-9 w-full rounded-lg border border-transparent bg-[#F3F4F5] pl-9 pr-9 text-[11.5px] text-[#1A1A2E] placeholder:text-[#8B929D] hover:bg-[#ECEEF0] focus-visible:border-gold focus-visible:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/20"
            />
            {activeInvoiceFilters.search && (
              <button type="button" onClick={() => activeInvoiceFilters.setSearch("")} aria-label="Effacer la recherche" className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#8B929D] hover:bg-black/[0.05] hover:text-[#374151] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30">
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 lg:ml-auto lg:flex-nowrap">
            <select
              value={activeInvoiceFilters.source}
              onChange={(event) => activeInvoiceFilters.setSource(event.target.value)}
              aria-label="Filtrer par source"
              className="h-9 rounded-lg border border-black/[0.09] bg-white px-2.5 text-[10.5px] text-[#4B5563] shadow-[0_1px_1px_rgba(13,21,38,0.03)] focus-visible:border-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/20"
            >
              <option value="all">Toutes les sources</option>
              <option value="Import manuel">{manualImportLabel}</option>
              <option>Gmail</option>
              <option>Outlook</option>
              <option>Email reçu</option>
            </select>

            <div className="inline-flex h-9 items-center rounded-lg border border-black/[0.09] bg-white px-2 shadow-[0_1px_1px_rgba(13,21,38,0.03)] focus-within:border-gold focus-within:ring-2 focus-within:ring-gold/20">
              <CalendarDays size={13} aria-hidden="true" className="mr-1.5 flex-shrink-0 text-[#8B929D]" />
              <input type="date" name={`purchase-${tab}-date-from`} aria-label="Date de début" value={activeInvoiceFilters.dateFrom} onChange={(event) => activeInvoiceFilters.setDateFrom(event.target.value)} onClick={(event) => event.currentTarget.showPicker?.()} className="invoice-date-input h-8 w-[88px] border-0 bg-transparent px-1 text-[10.5px] tabular-nums text-[#4B5563] focus-visible:outline-none" />
              <span aria-hidden="true" className="px-0.5 text-[11px] text-[#B1B6BE]">–</span>
              <input type="date" name={`purchase-${tab}-date-to`} aria-label="Date de fin" value={activeInvoiceFilters.dateTo} onChange={(event) => activeInvoiceFilters.setDateTo(event.target.value)} onClick={(event) => event.currentTarget.showPicker?.()} className="invoice-date-input h-8 w-[88px] border-0 bg-transparent px-1 text-[10.5px] tabular-nums text-[#4B5563] focus-visible:outline-none" />
            </div>

            {hasActiveInvoiceFilters && (
              <button type="button" onClick={() => { activeInvoiceFilters.setSearch(""); activeInvoiceFilters.setSource("all"); activeInvoiceFilters.setDateFrom(""); activeInvoiceFilters.setDateTo(""); }} aria-label="Effacer tous les filtres" title="Effacer les filtres" className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-[#7B828D] hover:bg-[#F1F2F4] hover:text-[#20252D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30">
                <X size={14} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* ─── Upload zone (À traiter only) ────────────────────────────────── */}
      {tab === "pending" && (
        <>
          {isExpenseNotes && (
            <div
              className={`mb-4 border-2 bg-white px-4 py-3.5 transition-all ${dragOver ? "border-gold bg-gold/[0.04]" : "border-dashed border-[#D1D5DB]"}`}
              style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}
              onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(event) => { event.preventDefault(); setDragOver(false); if (event.dataTransfer.files.length) handleFiles(event.dataTransfer.files); }}
            >
              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple className="hidden"
                onChange={(e) => { if (e.target.files?.length) { handleFiles(e.target.files); e.target.value = ""; } }} />
              <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" className="hidden"
                onChange={(e) => { if (e.target.files?.length) { handleFiles(e.target.files); e.target.value = ""; } }} />
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 text-left">
                  <div className="mb-0.5 text-[13.5px] font-semibold text-[#1A1A2E]">Importez vos notes de frais</div>
                  <div className="text-[11.5px] text-[#8A909B]">L’IA dédiée aux notes de frais extrait le commerçant, le montant payé, la TVA visible et la date.</div>
                  <div className="mt-1 text-[10px] text-[#A1A6B0]">JPG · PNG · PDF · WebP · 10 Mo max · Import multiple</div>
                </div>
                <div className="flex flex-wrap gap-2 lg:flex-shrink-0 lg:justify-end">
                  <button data-permission="document:create" onClick={() => fileInputRef.current?.click()} className="btn workspace-action-outlined">
                    <Upload size={13} /> Importer
                  </button>
                  <button data-permission="document:create" onClick={() => cameraInputRef.current?.click()} className="btn btn-outline lg:hidden">
                    <Camera size={13} /> Prendre une photo
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* In-progress uploads */}
          {uploadingFiles.length > 0 && (
            <div className="flex flex-col gap-1.5 mb-3">
              {uploadingFiles.map((f) => (
                <div key={f.tempId} className="bg-white border border-[rgba(0,0,0,0.07)] rounded-xl px-4 py-3 flex items-center gap-3" style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
                  <div className="w-10 h-10 rounded-lg bg-[#F3F4F6] flex items-center justify-center flex-shrink-0">
                    {f.state === "error" ? <X size={16} className="text-[#DC2626]" />
                      : f.state === "done" ? <CheckCircle size={16} className="text-[#059669]" />
                      : <Loader2 size={16} className="animate-spin text-gold" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[12.5px] font-medium text-[#1A1A2E] truncate">{f.name}</div>
                    <div className={`text-[11px] mt-0.5 ${f.state === "error" ? "text-[#DC2626]" : f.state === "done" ? "text-[#059669]" : "text-gold"}`}>
                      {f.state === "uploading" && <span className="inline-flex items-center gap-1"><Upload size={11} /> Envoi en cours...</span>}
                      {f.state === "processing" && <span className="inline-flex items-center gap-1"><Search size={11} /> Extraction IA...</span>}
                      {f.state === "done" && (
                        <span className="inline-flex items-center gap-1">
                          <CheckCircle size={11} aria-hidden="true" /> Extrait !
                        </span>
                      )}
                      {f.state === "error" && <span className="inline-flex items-center gap-1"><AlertCircle size={11} /> {f.error ?? "Erreur"}</span>}
                    </div>
                  </div>
                  {f.state === "processing" && (
                    <div className="w-24 h-1 bg-[#F3F4F6] rounded-full overflow-hidden flex-shrink-0">
                      <div className="h-full bg-gold rounded-full animate-pulse" style={{ width: "65%" }} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

        </>
      )}

      {/* ─── Loading ─────────────────────────────────────────────────────── */}
      {loading && (
        <div className="flex flex-col gap-2">
          {[1, 2].map((i) => <div key={i} className="h-36 bg-white rounded-xl border border-[rgba(0,0,0,0.07)] animate-pulse" />)}
        </div>
      )}

      {/* ─── Traités: accounting ledger ──────────────────────────────────── */}
      {!loading && tab === "matched" && (
        <LedgerView receipts={filteredMatched} onPreview={setPreviewReceipt} hasActiveFilters={hasActiveInvoiceFilters} expenseNotes={isExpenseNotes} />
      )}

      {/* ─── Suppliers: consolidated purchase directory ─────────────────── */}
      {!loading && tab === "suppliers" && (
        <SuppliersView suppliers={suppliers} receipts={receipts} onSaved={load} />
      )}

      {/* ─── Pending / Ignored: empty state ─────────────────────────────── */}
      {!loading && (tab === "pending" || tab === "ignored") && tabItems.length === 0 && (
        <div className="empty-state">
          {hasActiveInvoiceFilters ? (
            <>
              <div className="mb-3 flex justify-center text-[#9CA3AF]"><Search size={36} /></div>
              <p className="text-[13px] font-medium text-[#6B7280]">
                {isExpenseNotes ? "Aucune note de frais ne correspond aux filtres sélectionnés." : "Aucune facture ne correspond aux filtres sélectionnés."}
              </p>
              <p className="mt-1 text-[11.5px] text-[#9CA3AF]">
                Modifiez la recherche, la source ou la période.
              </p>
            </>
          ) : (
          <>
          <div className="mb-3 flex justify-center text-[#9CA3AF]">
            {tab === "pending" ? (dossierId && inboxEmail ? <Mail size={36} /> : <Inbox size={36} />) : <FolderOpen size={36} />}
          </div>
          <p className="text-[13px] font-medium text-[#6B7280]">
            {tab === "pending"
              ? isExpenseNotes ? "Aucune note de frais reçue" : "Aucune facture reçue"
              : isExpenseNotes ? "Aucune note de frais ignorée" : "Aucune facture ignorée"}
          </p>
          {tab === "pending" && dossierId && inboxEmail ? (
            <>
              <p className="text-[11.5px] text-[#9CA3AF] mt-1 mb-4">
                Donnez cette adresse à vos fournisseurs — leurs factures apparaîtront ici automatiquement.
              </p>
              <div className="flex items-center gap-2 bg-[#F9F9F6] border border-[rgba(0,0,0,0.08)] rounded-lg px-3 py-2.5 max-w-sm mx-auto mb-4">
                <code className="flex-1 text-[12px] font-mono text-[#1A1A2E] text-left truncate">{inboxEmail}</code>
                <button
                  onClick={() => { navigator.clipboard.writeText(inboxEmail); import("react-hot-toast").then(m => m.default.success("Adresse copiée !")); }}
                  className="flex-shrink-0 text-[11px] font-medium text-gold hover:text-[#A87040] transition-colors"
                >
                  <span className="inline-flex items-center gap-1"><Clipboard size={12} /> Copier</span>
                </button>
              </div>
              <button onClick={() => fileInputRef.current?.click()} className="btn btn-outline text-[12px]">
                <Upload size={12} /> Ou importer manuellement
              </button>
            </>
          ) : (
            <>
              <p className="text-[11.5px] text-[#9CA3AF] mt-1">
                {tab === "pending"
                  ? isExpenseNotes ? "Toutes vos notes de frais ont été traitées !" : "Toutes vos factures fournisseurs ont été traitées !"
                  : isExpenseNotes ? "Les notes de frais ignorées apparaissent ici." : "Les factures ignorées apparaissent ici."}
              </p>
              {tab === "pending" && (
                <button onClick={() => fileInputRef.current?.click()} className="btn btn-gold mt-4 text-[12px]">
                  <Upload size={12} /> {isExpenseNotes ? "Importer une note de frais" : "Importer une facture"}
                </button>
              )}
            </>
          )}
          </>
          )}
        </div>
      )}

      {/* ─── Cards (pending / ignored) ───────────────────────────────────── */}
      {!loading && (tab === "pending" || tab === "ignored") && tabItems.length > 0 && (
        <div className="flex flex-col gap-3">
          {tabItems.map((r) =>
            tab === "pending" ? (
              <PurchaseReviewWorkspace
                key={r.id}
                receipt={r}
                suppliers={suppliers}
                originalPurchases={originalPurchases}
                accountingSettings={accountingSettings}
                form={forms[r.id] ?? initForm(r.ocr_data, isExpenseNotes, accountingSettings)}
                saving={saving.has(r.id)}
                savingEdits={savingEdits.has(r.id)}
                hasUnsavedChanges={dirtyReceipts.has(r.id)}
                onFormChange={(field, val) => updateForm(r.id, field, val)}
                onConfirm={() => confirmReceipt(r.id)}
                onSave={() => saveReceiptEdits(r.id)}
                onIgnore={() => ignoreReceipt(r.id)}
                onClose={() => {}}
                onPrevious={() => {}}
                onNext={() => {}}
                hasPrevious={false}
                hasNext={false}
                position={1}
                total={1}
                inline
                onOpenFullScreen={() => setPreviewReceipt(r)}
                onDelete={isExpenseNotes ? undefined : () => deleteReceipt(r)}
                deleting={deletingReceiptId === r.id}
                expenseNotes={isExpenseNotes}
                categoryOptions={categoryOptions}
              />
            ) : (
              <ProcessedCard
                key={r.id}
                receipt={r}
                expenseNotes={isExpenseNotes}
                previewing={previewReceipt?.id === r.id}
                deleting={deletingReceiptId === r.id}
                onRecover={() => recoverReceipt(r.id)}
                onDelete={isExpenseNotes ? undefined : () => deleteReceipt(r)}
                onPreview={() => setPreviewReceipt(previewReceipt?.id === r.id ? null : r)}
              />
            )
          )}
        </div>
      )}

      {/* ─── Preview panel ───────────────────────────────────────────────── */}
      {previewReceipt && tab === "pending" ? (
        <PurchaseReviewWorkspace
          key={previewReceipt.id}
          receipt={previewReceipt}
          suppliers={suppliers}
          originalPurchases={originalPurchases}
          accountingSettings={accountingSettings}
          form={forms[previewReceipt.id] ?? initForm(previewReceipt.ocr_data, isExpenseNotes, accountingSettings)}
          saving={saving.has(previewReceipt.id)}
          savingEdits={savingEdits.has(previewReceipt.id)}
          hasUnsavedChanges={dirtyReceipts.has(previewReceipt.id)}
          onFormChange={(field, val) => updateForm(previewReceipt.id, field, val)}
          onConfirm={() => confirmReceipt(previewReceipt.id)}
          onSave={() => saveReceiptEdits(previewReceipt.id)}
          onIgnore={() => ignoreReceipt(previewReceipt.id)}
          onClose={closePreview}
          onPrevious={() => moveReview(-1)}
          onNext={() => moveReview(1)}
          hasPrevious={previewPendingIndex > 0}
          hasNext={previewPendingIndex >= 0 && previewPendingIndex < reviewReceipts.length - 1}
          position={previewPendingIndex + 1}
          total={reviewReceipts.length}
          expenseNotes={isExpenseNotes}
          categoryOptions={categoryOptions}
        />
      ) : previewReceipt ? (
        <PreviewPanel
          key={previewReceipt.id}
          receipt={previewReceipt}
          onClose={closePreview}
        />
      ) : null}
    </div>
  );
}

// ─── Suppliers View ──────────────────────────────────────────────────────────

type SupplierCoordinatesForm = {
  ice: string;
  fiscalId: string;
  rib: string;
  iban: string;
};

type SupplierSortKey = "name" | "total" | "count" | "latest";
type SupplierViewMode = "cards" | "rows";

function supplierInitials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0])
    .join("")
    .toUpperCase();
}

function SuppliersView({ suppliers, receipts, onSaved }: { suppliers: SupplierSummary[]; receipts: ReceiptWithUrl[]; onSaved: () => Promise<void> }) {
  const supabase = createClient();
  const pathname = usePathname();
  const requestedSupplier = useSearchParams().get("supplier") ?? "";
  const [search, setSearch] = useWorkspaceState("purchases.search", requestedSupplier);
  const [sortKey, setSortKey] = useWorkspaceState<SupplierSortKey>("purchases.sortKey", "name");
  const [sortAscending, setSortAscending] = useWorkspaceState("purchases.sortAscending", true);
  const [viewMode, setViewMode] = useWorkspaceState<SupplierViewMode>("purchases.viewMode", "rows");
  const [editingKey, setEditingKey] = useWorkspaceState<string | null>("supplier.editingKey", null);
  const [editForm, setEditForm] = useWorkspaceState<SupplierCoordinatesForm>("supplier.editForm", { ice: "", fiscalId: "", rib: "", iban: "" });
  const originalSupplier = suppliers.find(supplier => supplier.key === editingKey);
  useWorkspaceDirty("supplier-coordinates", Boolean(originalSupplier && (
    editForm.ice !== (originalSupplier.ice ?? "") || editForm.fiscalId !== (originalSupplier.fiscalId ?? "")
    || editForm.rib !== (originalSupplier.rib ?? "") || editForm.iban !== (originalSupplier.iban ?? "")
  )));
  const [savingSupplier, setSavingSupplier] = useState(false);
  const normalizedSearch = search.trim().toLocaleLowerCase("fr");
  const filtered = normalizedSearch
    ? suppliers.filter((supplier) => `${supplier.name} ${supplier.ice ?? ""} ${supplier.fiscalId ?? ""} ${supplier.rib ?? ""} ${supplier.iban ?? ""}`.toLocaleLowerCase("fr").includes(normalizedSearch))
    : suppliers;
  const displayedSuppliers = [...filtered].sort((left, right) => {
    const direction = sortAscending ? 1 : -1;
    if (sortKey === "total") return (left.totalTtc - right.totalTtc) * direction;
    if (sortKey === "count") return (left.invoiceCount - right.invoiceCount) * direction;
    if (sortKey === "latest") return left.latestDate.localeCompare(right.latestDate) * direction;
    return left.name.localeCompare(right.name, "fr") * direction;
  });

  function selectSort(nextKey: SupplierSortKey) {
    if (nextKey === sortKey) {
      setSortAscending(current => !current);
      return;
    }
    setSortKey(nextKey);
    setSortAscending(nextKey === "name");
  }

  function startEditing(supplier: SupplierSummary) {
    setEditingKey(supplier.key);
    setEditForm({
      ice: supplier.ice ?? "",
      fiscalId: supplier.fiscalId ?? "",
      rib: supplier.rib ?? "",
      iban: supplier.iban ?? "",
    });
  }

  async function saveSupplier(supplier: SupplierSummary) {
    const targetReceipts = receipts.filter(receipt => supplier.receiptIds.includes(receipt.id));
    if (!targetReceipts.length) {
      toast.error("Aucune facture liée à ce fournisseur.");
      return;
    }

    setSavingSupplier(true);
    const coordinates = {
      supplier_ice: editForm.ice.trim() || null,
      supplier_if: editForm.fiscalId.trim() || null,
      supplier_rib: editForm.rib.trim() || null,
      supplier_iban: editForm.iban.trim() || null,
    };
    const results = await Promise.all(targetReceipts.map(receipt =>
      supabase
        .from("receipts")
        .update({ ocr_data: { ...receipt.ocr_data, ...coordinates } })
        .eq("id", receipt.id),
    ));
    setSavingSupplier(false);

    if (results.some(result => result.error)) {
      toast.error("Certaines coordonnées n’ont pas pu être enregistrées.");
      await onSaved();
      return;
    }

    setEditingKey(null);
    await onSaved();
    toast.success("Coordonnées du fournisseur mises à jour.");
  }

  if (suppliers.length === 0) {
    return (
      <div className="empty-state">
        <Building2 size={34} className="mb-3 text-[#9CA3AF]" aria-hidden="true" />
        <p className="text-[13px] font-medium text-[#6B7280]">Aucun fournisseur identifié</p>
        <p className="mt-1 text-[11.5px] text-[#9CA3AF]">Les fournisseurs apparaîtront ici dès qu’une facture d’achat sera reçue.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2.5 border-y border-black/[0.07] py-2.5 xl:flex-row xl:items-center">
        <div className="relative min-w-0 flex-1 xl:max-w-[320px]">
          <Search size={14} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8B929D]" />
          <input
            type="search"
            name="supplier-search"
            autoComplete="off"
            aria-label="Rechercher un fournisseur"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape") setSearch(""); }}
            className="h-9 w-full rounded-lg border border-transparent bg-[#F3F4F5] pl-9 pr-9 text-[11.5px] text-[#1A1A2E] placeholder:text-[#8B929D] hover:bg-[#ECEEF0] focus-visible:border-gold focus-visible:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/20"
            placeholder="Rechercher un fournisseur, ICE, IF ou RIB…"
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} aria-label="Effacer la recherche" className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#8B929D] hover:bg-black/[0.05] hover:text-[#374151] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30">
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>

        <div role="group" aria-label="Trier les fournisseurs" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {([
            ["name", "Nom"],
            ["total", "Total achats"],
            ["count", "Factures"],
            ["latest", "Dernière facture"],
          ] as [SupplierSortKey, string][]).map(([key, label]) => {
            const active = sortKey === key;
            const SortIcon = sortAscending ? ArrowUp : ArrowDown;
            return (
              <button
                key={key}
                type="button"
                onClick={() => selectSort(key)}
                aria-pressed={active}
                className={`flex h-8 flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30 ${active ? "bg-[#20252D] text-white" : "text-[#626975] hover:bg-[#F1F2F4] hover:text-[#20252D]"}`}
              >
                {label}
                {active && <SortIcon size={10} className="text-white/65" aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        <div className="flex items-center xl:ml-auto">
          <div className="flex h-9 items-center rounded-lg border border-black/[0.09] bg-[#F1F2F3] p-0.5 shadow-[0_1px_1px_rgba(13,21,38,0.03)]" aria-label="Mode d’affichage">
            <button type="button" onClick={() => setViewMode("cards")} aria-label="Afficher en cartes" aria-pressed={viewMode === "cards"} title="Vue cartes" className={`flex h-8 w-9 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30 ${viewMode === "cards" ? "bg-white text-gold shadow-sm" : "text-[#777E8B] hover:text-[#1A1A2E]"}`}>
              <LayoutGrid size={14} />
            </button>
            <button type="button" onClick={() => setViewMode("rows")} aria-label="Afficher horizontalement" aria-pressed={viewMode === "rows"} title="Vue horizontale" className={`flex h-8 w-9 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30 ${viewMode === "rows" ? "bg-white text-gold shadow-sm" : "text-[#777E8B] hover:text-[#1A1A2E]"}`}>
              <Rows3 size={14} />
            </button>
          </div>
        </div>
      </div>

      {displayedSuppliers.length === 0 ? (
        <div className="empty-state">Aucun fournisseur ne correspond à « {search.trim()} ».</div>
      ) : (
        <div className={`grid grid-cols-1 gap-2.5 ${viewMode === "cards" ? "sm:grid-cols-2 lg:grid-cols-3" : ""}`}>
          {displayedSuppliers.map((supplier) => (
            <div
              key={supplier.key}
              className={`client-card group relative flex flex-col overflow-hidden !p-0 transition-all hover:border-gold/40 ${viewMode === "rows" ? "md:flex-row md:items-stretch" : ""}`}
            >
              <Link href={`${pathname.replace(/\/(?:achats|inbox)$/, "/achats")}/fournisseurs/${supplier.receiptIds[0]}`} aria-label={`Voir la fiche de ${supplier.name}`} className="absolute inset-0 z-[1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold" />
              <div className={`flex min-w-0 gap-3 p-4 ${viewMode === "rows" ? "md:w-[280px] md:flex-shrink-0" : ""}`}>
                <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center bg-[#0D1526] text-[13px] font-bold text-gold">
                  {supplierInitials(supplier.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-[#1A1A2E]">{supplier.name}</div>
                  <OpenWorkspaceTab href={`${pathname.replace(/\/(?:achats|inbox)$/, "/achats")}/fournisseurs/${supplier.receiptIds[0]}`} title={`Fournisseur · ${supplier.name}`} />
                  <div className="mt-1 space-y-0.5">
                    <div className="truncate text-[11px] text-[#6B7280]">ICE: {supplier.ice || "—"}</div>
                    <div className="truncate text-[11px] text-[#6B7280]">IF: {supplier.fiscalId || "—"}</div>
                  </div>
                </div>
              </div>

              <div className={`grid grid-cols-3 gap-4 border-t border-[rgba(0,0,0,0.08)] px-4 py-3 ${viewMode === "rows" ? "md:w-[330px] md:flex-shrink-0 md:border-l md:border-t-0 md:items-center" : ""}`}>
                <div className="text-[11px] text-[#6B7280]"><strong className="block text-[12px] font-semibold text-[#1A1A2E]">{fmt(supplier.totalTtc)} MAD</strong>Total achats</div>
                <div className="text-[11px] text-[#6B7280]"><strong className="block text-[12px] font-semibold text-[#1A1A2E]">{supplier.invoiceCount}</strong>Factures</div>
                <div className="text-[11px] text-[#6B7280]"><strong className="block text-[12px] font-semibold text-[#1A1A2E]">{supplier.latestDate ? fmtDate(supplier.latestDate) : "—"}</strong>Dernière</div>
              </div>

              <div className={`min-w-0 flex-1 border-t border-[rgba(0,0,0,0.06)] px-4 py-3 ${viewMode === "rows" ? "md:border-l md:border-t-0" : ""}`}>
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.45px] text-[#9CA3AF]">Coordonnées du fournisseur</div>
                {editingKey === supplier.key ? (
                  <div className="relative z-[2] grid gap-2 sm:grid-cols-2">
                    <input aria-label="ICE du fournisseur" value={editForm.ice} onChange={event => setEditForm(current => ({ ...current, ice: event.target.value }))} className="input h-8 w-full text-[11px]" placeholder="ICE" />
                    <input aria-label="IF du fournisseur" value={editForm.fiscalId} onChange={event => setEditForm(current => ({ ...current, fiscalId: event.target.value }))} className="input h-8 w-full text-[11px]" placeholder="IF" />
                    <input aria-label="RIB du fournisseur" value={editForm.rib} onChange={event => setEditForm(current => ({ ...current, rib: event.target.value }))} className="input h-8 w-full text-[11px]" placeholder="RIB" />
                    <input aria-label="IBAN du fournisseur" value={editForm.iban} onChange={event => setEditForm(current => ({ ...current, iban: event.target.value }))} className="input h-8 w-full text-[11px]" placeholder="IBAN" />
                    <div className="flex gap-2 sm:col-span-2">
                      <button data-permission="document:create" disabled={savingSupplier} onClick={() => saveSupplier(supplier)} className="inline-flex items-center gap-1 rounded-md bg-[#0D1526] px-2.5 py-1.5 text-[10.5px] font-semibold text-white disabled:opacity-50">
                        {savingSupplier ? <Loader2 size={11} className="animate-spin" /> : <CheckCircle size={11} />} Enregistrer
                      </button>
                      <button disabled={savingSupplier} onClick={() => setEditingKey(null)} className="rounded-md border border-black/10 px-2.5 py-1.5 text-[10.5px] font-semibold text-[#6B7280] disabled:opacity-50">Annuler</button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1 text-[11px] text-[#6B7280]">
                    <div className="truncate" title={supplier.rib || undefined}><span className="font-semibold text-[#4B5260]">RIB:</span> {supplier.rib || "—"}</div>
                    <div className="truncate" title={supplier.iban || undefined}><span className="font-semibold text-[#4B5260]">IBAN:</span> {supplier.iban || "—"}</div>
                  </div>
                )}
              </div>

              <div className={`flex items-center justify-between gap-3 border-t border-[rgba(0,0,0,0.06)] px-4 py-3 ${viewMode === "rows" ? "md:w-[140px] md:flex-shrink-0 md:flex-col md:items-start md:justify-center md:border-l md:border-t-0" : ""}`}>
                <Link href={`${pathname.replace(/\/(?:achats|inbox)$/, "/achats")}/fournisseurs/${supplier.receiptIds[0]}`} className="relative z-[2] inline-flex items-center gap-1.5 text-[11.5px] font-medium text-gold hover:underline"><FileText size={12} /> Voir la fiche →</Link>
                {editingKey !== supplier.key && (
                  <button data-permission="document:create" onClick={() => startEditing(supplier)} className="relative z-[2] inline-flex items-center gap-1 text-[10.5px] font-medium text-gold opacity-70 transition-opacity group-hover:opacity-100">
                    <Pencil size={10} /> Modifier →
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Accounting Ledger View ───────────────────────────────────────────────────

function LedgerView({ receipts, onPreview, hasActiveFilters, expenseNotes = false }: { receipts: ReceiptWithUrl[]; onPreview: (receipt: ReceiptWithUrl) => void; hasActiveFilters?: boolean; expenseNotes?: boolean }) {
  const rows = receipts.map((r) => {
    const ocr = r.ocr_data;
    const { ht, tva, remise, commercialDiscount, settlementDiscount, ttc } = computeAmounts(ocr);
    const journal = ocr.type === "income" ? "VTE" : "ACH";
    return {
      id: r.id,
      journal,
      date: ocr.date ?? r.created_at?.split("T")[0] ?? "",
      vendor: ocr.vendor_name ?? ocr.vendor ?? "",
      ref: ocr.receipt_number ?? "",
      description: (ocr.description as string | null) ?? "",
      ht,
      tva,
      remise,
      commercialDiscount,
      settlementDiscount,
      ttc,
      tvaRate: ocr.tva_rate ?? 0,
      category: (ocr.category as string | null) ?? "",
      compte: (ocr as any).compte ?? "",
      paymentMethod: (ocr.payment_method as string | null) ?? "",
      receipt: r,
      controlStatus: r.control_status ?? "recorded",
    };
  });

  const totalHt = rows.reduce((s, r) => s + r.ht, 0);
  const totalTva = rows.reduce((s, r) => s + r.tva, 0);
  const totalDiscount = rows.reduce((s, r) => s + r.remise, 0);
  const totalTtc = rows.reduce((s, r) => s + r.ttc, 0);

  function exportCSV() {
    const headers = ["Journal", "Date", "Fournisseur", "Référence", "Description", "HT brut (MAD)", "TVA %", "TVA (MAD)", "Réduction commerciale HT (MAD)", "Escompte HT (MAD)", "TTC net (MAD)", "Catégorie", "Compte", "Mode paiement"];
    const csvRows = [
      headers.join(","),
      ...rows.map((r) => [
        r.journal,
        r.date,
        `"${r.vendor.replace(/"/g, '""')}"`,
        r.ref,
        `"${r.description.replace(/"/g, '""')}"`,
        r.ht.toFixed(2),
        r.tvaRate,
        r.tva.toFixed(2),
        r.commercialDiscount.toFixed(2),
        r.settlementDiscount.toFixed(2),
        r.ttc.toFixed(2),
        `"${r.category.replace(/"/g, '""')}"`,
        r.compte,
        r.paymentMethod,
      ].join(",")),
    ];
    downloadFile(csvRows.join("\n"), `mohasib-export-${today()}.csv`, "text/csv;charset=utf-8;");
  }

  function exportFEC() {
    const headers = "JournalCode|JournalLib|EcritureNum|EcritureDate|CompteNum|CompteLib|PieceRef|PieceDate|EcritureLib|Debit|Credit|ValidDate";
    const fecRows = rows.map((r, i) => {
      const num = String(i + 1).padStart(6, "0");
      const date = r.date.replace(/-/g, "");
      const debit = r.ttc.toFixed(2).replace(".", ",");
      const lib = r.journal === "VTE" ? "Ventes" : "Achats";
      return [r.journal, lib, num, date, r.compte || "6110", r.category || "", r.ref, date, r.description || r.vendor, debit, "0,00", date].join("|");
    });
    downloadFile([headers, ...fecRows].join("\r\n"), `mohasib-fec-${today()}.txt`, "text/plain;charset=utf-8;");
  }

  function downloadFile(content: string, name: string, type: string) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    URL.revokeObjectURL(url);
  }

  function today() { return new Date().toISOString().split("T")[0]; }

  if (receipts.length === 0) {
    return (
      <div className="bg-white border border-[rgba(0,0,0,0.07)] rounded-xl px-5 py-12 text-center" style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
        {hasActiveFilters ? <Search size={32} className="mx-auto mb-3 text-[#9CA3AF]" aria-hidden="true" /> : <CheckCircle size={32} className="mx-auto mb-3 text-[#059669]" aria-hidden="true" />}
        <p className="text-[13px] font-medium text-[#6B7280]">
          {hasActiveFilters
            ? expenseNotes ? "Aucune note de frais traitée ne correspond aux filtres sélectionnés." : "Aucune facture traitée ne correspond aux filtres sélectionnés."
            : expenseNotes ? "Aucune note de frais traitée" : "Aucune facture traitée"}
        </p>
        <p className="text-[11.5px] text-[#9CA3AF] mt-1">
          {hasActiveFilters
            ? "Modifiez la recherche, la source ou la période."
            : expenseNotes ? "Importez vos notes de frais pour les traiter." : "Importez vos factures fournisseurs pour les traiter."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">

      {/* Summary metric cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {([
          { label: "Total HT", value: fmt(totalHt), sub: "MAD", color: "#1A1A2E" },
          { label: "Total TVA", value: fmt(totalTva), sub: "MAD", color: "#D97706" },
          { label: "Total réductions HT", value: fmt(totalDiscount), sub: "MAD", color: "#7C3AED" },
          { label: "Total TTC net", value: fmt(totalTtc), sub: "MAD", color: "var(--gold)" },
          { label: "Écritures confirmées", value: String(rows.length), sub: "entrées", color: "#059669" },
        ]).map((m) => (
          <div key={m.label} className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl p-4" style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
            <div className="text-[10.5px] text-[#9CA3AF] uppercase tracking-[0.5px] mb-2">{m.label}</div>
            <div className="text-[20px] font-bold leading-none" style={{ color: m.color }}>{m.value}</div>
            <div className="text-[10px] text-[#9CA3AF] mt-1">{m.sub}</div>
          </div>
        ))}
      </div>

      {/* Export buttons */}
      <div className="flex items-center justify-between">
        <span className="text-[11.5px] text-[#9CA3AF]">{rows.length} écriture{rows.length > 1 ? "s" : ""}</span>
        <div className="flex gap-2">
          <button
            onClick={exportCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] text-[#374151] border border-[rgba(0,0,0,0.12)] rounded-lg hover:bg-[#F9F9F6] transition-colors"
          >
            <Download size={12} /> Export CSV
          </button>
          <button
            onClick={exportFEC}
            className="flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] text-[#374151] border border-[rgba(0,0,0,0.12)] rounded-lg hover:bg-[#F9F9F6] transition-colors"
          >
            <Download size={12} /> Export FEC
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-[rgba(0,0,0,0.08)] rounded-xl overflow-hidden" style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.05)" }}>
        <div className="overflow-x-auto">
          <table className="w-full text-[11.5px] border-collapse min-w-[1340px]">
            <thead>
              <tr className="bg-[#F9F9F6] border-b border-[rgba(0,0,0,0.08)]">
                {[
                  ["Journal", "text-left"],
                  ["Date", "text-left"],
                  ["Fournisseur / Réf.", "text-left"],
                  ["Description", "text-left"],
                  ["Montant HT brut", "text-right"],
                  ["TVA %", "text-center"],
                  ["TVA MAD", "text-right"],
                  ["Réduction commerciale HT", "text-right"],
                  ["Escompte HT", "text-right"],
                  ["TTC net", "text-right"],
                  ["Catégorie", "text-left"],
                  ["Compte comptable", "text-left"],
                  ["Mode de paiement", "text-left"],
                  ["Statut", "text-left"],
                  ["Contrôle", "text-right"],
                ].map(([label, align]) => (
                  <th key={label} className={`${align} px-3 py-2.5 font-semibold text-[#6B7280] whitespace-nowrap text-[10.5px] uppercase tracking-[0.4px]`}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => (
                <tr
                  key={row.id}
                  className={`border-b border-[rgba(0,0,0,0.04)] transition-colors hover:bg-gold/[0.05] ${idx % 2 === 1 ? "bg-[#FAFAFA]" : "bg-white"}`}
                >
                  <td className="px-3 py-2.5 font-mono font-bold text-gold whitespace-nowrap">{row.journal}</td>
                  <td className="px-3 py-2.5 text-[#374151] whitespace-nowrap">{row.date ? fmtDate(row.date) : "—"}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-[#1A1A2E] truncate max-w-[130px]">{row.vendor || "—"}</div>
                    {row.ref && <div className="text-[10px] text-[#9CA3AF] font-mono mt-0.5">#{row.ref}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-[#374151]">
                    <div className="truncate max-w-[160px]">{row.description || "—"}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right text-[#1A1A2E]">{fmt(row.ht)}</td>
                  <td className="px-3 py-2.5 text-center">
                    {row.tvaRate > 0 ? (
                      <span className="inline-block px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-[#FEF3C7] text-[#92400E]">{row.tvaRate}%</span>
                    ) : (
                      <span className="text-[#D1D5DB] text-[10px]">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right text-[#9CA3AF]">
                    {row.tva > 0 ? fmt(row.tva) : <span className="text-[#D1D5DB]">—</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right text-[#7C3AED]">
                    {row.commercialDiscount > 0 ? fmt(row.commercialDiscount) : <span className="text-[#D1D5DB]">—</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right text-[#2563EB]">
                    {row.settlementDiscount > 0 ? fmt(row.settlementDiscount) : <span className="text-[#D1D5DB]">—</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right font-bold text-[#1A1A2E]">{fmt(row.ttc)}</td>
                  <td className="px-3 py-2.5">
                    {row.category ? (
                      <span className="inline-block px-2 py-0.5 rounded-full text-[9.5px] font-medium bg-[#F3F4F6] text-[#374151] whitespace-nowrap max-w-[120px] truncate">
                        {row.category}
                      </span>
                    ) : <span className="text-[#D1D5DB]">—</span>}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[10.5px] text-[#6B7280] whitespace-nowrap">{row.compte || "—"}</td>
                  <td className="px-3 py-2.5 text-[#374151] whitespace-nowrap capitalize">{row.paymentMethod || "—"}</td>
                  <td className="px-3 py-2.5">
                    <span className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-[#059669] whitespace-nowrap">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#059669] flex-shrink-0" />
                      {row.controlStatus === "paid" ? "Payé" : "Comptabilisé"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <PurchaseTabButton receipt={row.receipt} />
                    <button onClick={() => onPreview(row.receipt)} className="inline-flex items-center gap-1 rounded-md border border-black/10 px-2 py-1 text-[10px] font-semibold text-[#6B7280] hover:border-gold hover:text-gold">
                      <ShieldCheck size={11} /> Ouvrir
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Preview panel (fixed right) ──────────────────────────────────────────────

function PreviewPanel({ receipt: r, onClose }: { receipt: ReceiptWithUrl; onClose: () => void }) {
  const ocr = r.ocr_data;
  const isPdf = r.mime_type === "application/pdf";
  const previewUrl = r.signedUrl ?? (r.storage_path ? `/api/receipts/${r.id}/content` : undefined);

  return (
    <>
      <div className="fixed inset-0 bg-black/30 z-30 md:hidden" onClick={onClose} />
      <div className="fixed top-16 right-0 bottom-0 z-40 w-full md:w-[420px] lg:w-[480px] bg-white border-l border-[rgba(0,0,0,0.09)] flex flex-col"
        style={{ boxShadow: "-4px 0 24px rgba(0,0,0,0.08)" }}>
        <div className="flex items-start gap-3 px-4 py-3.5 border-b border-[rgba(0,0,0,0.08)] flex-shrink-0">
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold text-[#1A1A2E] truncate">
              {ocr.vendor_name ?? ocr.vendor ?? r.file_name ?? "Document"}
            </div>
            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#9CA3AF] flex-wrap">
              {ocr.date && <span className="inline-flex items-center gap-1"><CalendarDays size={11} /> {fmtDate(ocr.date)}</span>}
              {ocr.receipt_number && <span>#{ocr.receipt_number}</span>}
              {r.file_name && <span className="truncate max-w-[180px]">{r.file_name}</span>}
            </div>
          </div>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#374151] hover:bg-[#F3F4F6] transition-colors flex-shrink-0">
            <X size={14} />
          </button>
        </div>
        <ReceiptControlPanel receipt={r} />
        <div className="min-h-0 flex-1 overflow-auto bg-[#F3F4F6] flex items-start justify-center">
          {!previewUrl ? (
            <div className="flex flex-col items-center justify-center h-full w-full text-center p-8">
              <FileText size={40} className="text-[#D1D5DB] mb-3" />
              <p className="text-[12.5px] text-[#9CA3AF]">Aucun aperçu disponible</p>
            </div>
          ) : isPdf ? (
            <iframe src={previewUrl} className="w-full h-full" style={{ minHeight: "100%" }} title="Document PDF" />
          ) : (
            <div className="p-4 w-full flex items-start justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previewUrl} alt="document" className="max-w-full rounded-lg shadow-md" />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// ─── Purchase verification workspace ─────────────────────────────────────────

function PurchaseReviewWorkspace({
  receipt,
  suppliers,
  originalPurchases,
  accountingSettings,
  form,
  saving,
  savingEdits,
  hasUnsavedChanges,
  onFormChange,
  onConfirm,
  onSave,
  onIgnore,
  onClose,
  onPrevious,
  onNext,
  hasPrevious,
  hasNext,
  position,
  total,
  expenseNotes,
  categoryOptions,
  inline = false,
  onOpenFullScreen,
  onDelete,
  deleting = false,
}: {
  receipt: ReceiptWithUrl;
  suppliers: SupplierSummary[];
  originalPurchases: OriginalPurchaseOption[];
  accountingSettings: AccountingSettings;
  form: CardForm;
  saving: boolean;
  savingEdits: boolean;
  hasUnsavedChanges: boolean;
  onFormChange: (field: keyof CardForm, val: string) => void;
  onConfirm: () => void;
  onSave: () => void;
  onIgnore: () => void;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  hasPrevious: boolean;
  hasNext: boolean;
  position: number;
  total: number;
  expenseNotes: boolean;
  categoryOptions: string[];
  inline?: boolean;
  onOpenFullScreen?: () => void;
  onDelete?: () => void;
  deleting?: boolean;
}) {
  const [fullScreen, setFullScreen] = useState(!inline);
  const [mobilePane, setMobilePane] = useState<"document" | "data">("document");
  const [documentDrawerOpen, setDocumentDrawerOpen] = useState(false);
  const ocr = receipt.ocr_data;
  const isPdf = receipt.mime_type === "application/pdf";
  const previewUrl = receipt.signedUrl
    ?? (receipt.storage_path ? `/api/receipts/${receipt.id}/content` : undefined);

  const toggleFullScreen = () => {
    if (inline && !fullScreen && onOpenFullScreen) {
      onOpenFullScreen();
      return;
    }
    setFullScreen(current => !current);
  };

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && documentDrawerOpen) {
        setDocumentDrawerOpen(false);
      } else if (event.key === "Escape" && fullScreen) {
        if (inline) setFullScreen(false);
        else onClose();
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose, fullScreen, inline, documentDrawerOpen]);

  if (inline && !expenseNotes) {
    const amounts = computeReviewAmounts(form, false);
    const reference = ocr.invoice_number ?? ocr.receipt_number ?? "Sans référence";
    const isCreditNote = ocr.document_type === "avoir";
    const actionClass = "inline-flex h-9 w-9 items-center justify-center transition-colors focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50";

    const documentDrawer = documentDrawerOpen ? createPortal(
      <div className="fixed inset-0 z-[110]" role="dialog" aria-modal="true" aria-label="Aperçu de la facture">
        <button
          type="button"
          className="absolute inset-0 bg-[#0D1526]/35 backdrop-blur-[1px]"
          onClick={() => setDocumentDrawerOpen(false)}
          aria-label="Fermer l’aperçu de la facture"
        />
        <aside className="absolute inset-y-0 right-0 flex w-full max-w-[580px] flex-col bg-[#F3F4F6] shadow-[-18px_0_45px_rgba(13,21,38,0.22)]">
          <header className="flex h-16 flex-shrink-0 items-center gap-3 border-b border-black/10 bg-white px-4">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-[0.65px] text-gold">Facture fournisseur</div>
              <div className="truncate text-[13.5px] font-semibold text-[#1A1A2E]">{form.supplier || receipt.file_name || "Facture"}</div>
              <div className="mt-0.5 text-[10.5px] text-[#777E8B]">#{reference}{form.date ? ` · ${fmtDate(form.date)}` : ""}</div>
            </div>
            <button
              type="button"
              onClick={() => setDocumentDrawerOpen(false)}
              className="flex h-9 w-9 items-center justify-center border border-black/10 bg-white text-[#6B7280] hover:border-gold hover:text-gold"
              aria-label="Fermer"
            >
              <X size={16} />
            </button>
          </header>
          <div className="flex min-h-0 flex-1 items-start justify-center overflow-auto">
            {!previewUrl ? (
              <div className="flex h-full flex-col items-center justify-center p-8 text-center">
                <FileText size={38} className="mb-3 text-[#9CA3AF]" />
                <p className="text-[12.5px] text-[#6B7280]">Aucun aperçu disponible</p>
              </div>
            ) : isPdf ? (
              <iframe src={previewUrl} className="h-full min-h-[520px] w-full bg-white" title="Facture fournisseur PDF" />
            ) : (
              <div className="flex min-h-full w-full items-start justify-center p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewUrl} alt="Facture fournisseur" className="h-auto max-w-full bg-white shadow-lg" />
              </div>
            )}
          </div>
        </aside>
      </div>,
      document.body,
    ) : null;

    return (
      <>
      <article className="overflow-hidden border border-black/15 bg-white shadow-[0_1px_3px_rgba(13,21,38,0.06)]">
        <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <SourceBadge receipt={receipt} />
                <h2 className="truncate text-[13.5px] font-semibold text-[#1A1A2E]">
                  {form.supplier || receipt.file_name || "Facture fournisseur"}
                </h2>
              </div>
              {isCreditNote && (
                <span className={`${invoiceStatusText} text-violet-700`}>
                  Avoir fournisseur
                </span>
              )}
              <ConfidenceBadge confidence={ocr.confidence} overallConfidence={(ocr as Record<string, unknown>).overall_confidence as string | undefined} />
              <ControlBadge checks={receipt.control_checks} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[#777E8B]">
              <span className="font-medium text-[#4B5260]">#{reference}</span>
              <span>{form.date ? fmtDate(form.date) : "Date à compléter"}</span>
              {form.due_date && <span>Échéance {fmtDate(form.due_date)}</span>}
              {receipt.file_name && <span className="max-w-[240px] truncate">{receipt.file_name}</span>}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setDocumentDrawerOpen(true)}
              disabled={deleting}
              aria-label="Voir la facture"
              title="Voir la facture"
              className={`${actionClass} text-[#4B5260] hover:bg-black/5 hover:text-gold focus-visible:ring-gold/35`}
            >
              <Eye size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={toggleFullScreen}
              disabled={deleting}
              aria-label="Ouvrir et modifier"
              title="Ouvrir et modifier"
              className={`${actionClass} text-[#4B5260] hover:bg-black/5 hover:text-gold focus-visible:ring-gold/35`}
            >
              <Maximize2 size={16} aria-hidden="true" />
            </button>
            {onDelete && (
              <button
                type="button"
                data-permission="document:delete"
                onClick={onDelete}
                disabled={deleting || saving || savingEdits}
                aria-label="Supprimer définitivement la facture"
                title="Supprimer définitivement la facture"
                className={`${actionClass} text-[#4B5260] hover:bg-red-50 hover:text-red-600 focus-visible:ring-red-500/35`}
              >
                {deleting ? <Loader2 size={16} aria-hidden="true" className="animate-spin" /> : <Trash2 size={16} aria-hidden="true" />}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 border-t border-black/10 bg-[#F9FAFB] sm:grid-cols-5">
          {[
            ["HT brut", amounts.grossHt],
            ["Réductions", amounts.discountAmount],
            ["TVA", amounts.tvaAmount],
            ["TTC net", amounts.totalTtc],
          ].map(([label, value]) => (
            <div key={String(label)} className="border-r border-black/10 px-4 py-2.5 last:border-r-0">
              <div className="text-[9.5px] font-semibold uppercase tracking-[0.4px] text-[#9CA3AF]">{label}</div>
              <div className="mt-0.5 text-[12.5px] font-semibold tabular-nums text-[#1A1A2E]">{fmt(Number(value))} MAD</div>
            </div>
          ))}
          <div className="col-span-2 px-4 py-2.5 sm:col-span-1">
            <div className="text-[9.5px] font-semibold uppercase tracking-[0.4px] text-[#9CA3AF]">Catégorie</div>
            <div className="mt-0.5 truncate text-[12px] font-semibold text-[#4B5260]">{form.category || "À classer"}</div>
          </div>
        </div>
      </article>
      {documentDrawer}
      </>
    );
  }

  const workspace = (
    <div className={`purchase-review-workspace ${fullScreen ? "fixed inset-0 z-[100]" : "relative h-[760px] max-h-[85dvh] min-h-[420px] overflow-hidden rounded-xl border border-black/15"} flex flex-col bg-[#F3F4F6]`} role={fullScreen ? "dialog" : "region"} aria-modal={fullScreen ? true : undefined} aria-label={expenseNotes ? "Vérification de la note de frais" : "Vérification de la facture fournisseur"}>
      {(!inline || expenseNotes || fullScreen) && <header className="flex h-16 flex-shrink-0 items-center gap-3 border-b border-black/10 bg-white px-4 md:px-5">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-bold uppercase tracking-[0.7px] text-gold">{expenseNotes ? "Vérification de la note de frais" : "Vérification de la facture"}</div>
          <div className="truncate text-[14px] font-semibold text-[#1A1A2E]">
            {ocr.vendor_name ?? ocr.vendor ?? receipt.file_name ?? (expenseNotes ? "Note de frais" : "Facture fournisseur")}
          </div>
        </div>
        <div className="hidden items-center gap-2 text-[11px] text-[#8A909B] lg:flex">
          {ocr.date && <span>{fmtDate(ocr.date)}</span>}
          {ocr.receipt_number && <span>#{ocr.receipt_number}</span>}
        </div>
        {(!inline || fullScreen) && <div className="flex flex-shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onPrevious}
            disabled={!hasPrevious}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-black/10 bg-white text-[#6B7280] transition-colors hover:border-gold hover:text-gold disabled:cursor-not-allowed disabled:opacity-35"
            aria-label={expenseNotes ? "Note de frais précédente" : "Facture précédente"}
            title={expenseNotes ? "Note de frais précédente" : "Facture précédente"}
          >
            <ChevronLeft size={17} />
          </button>
          <span className="min-w-[48px] text-center text-[10.5px] font-semibold tabular-nums text-[#8A909B]" aria-live="polite">
            {position} / {total}
          </span>
          <button
            type="button"
            onClick={onNext}
            disabled={!hasNext}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-black/10 bg-white text-[#6B7280] transition-colors hover:border-gold hover:text-gold disabled:cursor-not-allowed disabled:opacity-35"
            aria-label={expenseNotes ? "Note de frais suivante" : "Facture suivante"}
            title={expenseNotes ? "Note de frais suivante" : "Facture suivante"}
          >
            <ChevronRight size={17} />
          </button>
        </div>}
        <button
          type="button"
          onClick={toggleFullScreen}
          aria-label={fullScreen ? "Revenir à la vue carte" : "Afficher en plein écran"}
          aria-pressed={fullScreen}
          className="flex h-9 flex-shrink-0 items-center gap-2 rounded-lg border border-black/10 bg-white px-3 text-[11px] font-semibold text-[#6B7280] hover:text-gold"
        >
          {fullScreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          <span className="hidden sm:inline">{fullScreen ? "Vue carte" : "Plein écran"}</span>
        </button>
        {!inline && <button
          type="button"
          onClick={onClose}
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-black/10 bg-white text-[#6B7280] transition-colors hover:border-gold hover:text-gold"
          aria-label="Fermer la vérification"
        >
          <X size={16} />
        </button>}
      </header>}

      <div className="grid grid-cols-2 border-b border-black/10 bg-white p-1 md:hidden">
        {(["document", "data"] as const).map((pane) => (
          <button
            key={pane}
            type="button"
            onClick={() => setMobilePane(pane)}
            aria-pressed={mobilePane === pane}
            className={`min-h-10 rounded-md text-[12px] font-semibold transition-colors ${mobilePane === pane ? "bg-[#0D1526] text-white" : "text-[#6B7280]"}`}
          >
            {pane === "document" ? "Document" : "Données extraites"}
          </button>
        ))}
      </div>

      <div className={`grid min-h-0 flex-1 ${expenseNotes ? "md:grid-cols-[minmax(430px,0.85fr)_minmax(0,1.15fr)]" : "md:grid-cols-[minmax(0,11fr)_minmax(280px,9fr)]"}`}>
        <section className={`${mobilePane === "document" ? "flex" : "hidden"} min-h-0 flex-col bg-[#E5E7EB] md:order-2 md:flex`} aria-label="Document original">
          {expenseNotes && <div className="flex h-10 flex-shrink-0 items-center border-b border-black/10 bg-[#F9FAFB] px-4">
            <span className="text-[10.5px] font-bold uppercase tracking-[0.55px] text-[#6B7280]">Document original</span>
          </div>}
          <div className="flex min-h-0 flex-1 items-start justify-center overflow-auto">
            {!previewUrl ? (
              <div className="flex h-full flex-col items-center justify-center p-8 text-center">
                <FileText size={40} className="mb-3 text-[#9CA3AF]" />
                <p className="text-[12.5px] text-[#6B7280]">Aucun aperçu disponible</p>
              </div>
            ) : isPdf ? (
              <iframe src={previewUrl} className="h-full min-h-[520px] w-full bg-white" title={expenseNotes ? "Note de frais PDF" : "Facture fournisseur PDF"} />
            ) : (
              <div className="flex min-h-full w-full items-start justify-center p-4 md:p-6">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={previewUrl} alt={expenseNotes ? "Note de frais à vérifier" : "Facture fournisseur à vérifier"} className="h-auto max-w-full bg-white shadow-lg" />
              </div>
            )}
          </div>
        </section>

        <section className={`${mobilePane === "data" ? "block" : "hidden"} min-h-0 overflow-y-auto bg-[#FFFFFF] md:order-1 md:block md:border-r md:border-black/10`} aria-label="Données extraites à vérifier">
          <ReceiptCard
            receipt={receipt}
            suppliers={suppliers}
            originalPurchases={originalPurchases}
            accountingSettings={accountingSettings}
            form={form}
            saving={saving}
            savingEdits={savingEdits}
            hasUnsavedChanges={hasUnsavedChanges}
            dismissing={false}
            previewing
            embedded
            onFormChange={onFormChange}
            onConfirm={onConfirm}
            onSave={onSave}
            onIgnore={onIgnore}
            onPreview={onClose}
            expenseNotes={expenseNotes}
            categoryOptions={categoryOptions}
            embeddedAction={!expenseNotes ? (
              <button
                type="button"
                onClick={toggleFullScreen}
                aria-label={fullScreen ? "Revenir à la vue carte" : "Afficher en plein écran"}
                aria-pressed={fullScreen}
                title={fullScreen ? "Revenir à la vue carte" : "Afficher en plein écran"}
                className="flex h-8 w-8 items-center justify-center border border-black/10 bg-white text-[#6B7280] transition-colors hover:border-gold hover:text-gold"
              >
                {fullScreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
            ) : undefined}
          />
        </section>
      </div>
    </div>
  );

  return fullScreen ? createPortal(workspace, document.body) : workspace;
}

type ReceiptControlPayload = {
  checks: InvoiceControlCheck[];
  events: Array<{ id: string; event_type: string; message: string; created_at: string; actor_label?: string | null }>;
};

function ReceiptControlPanel({ receipt }: { receipt: ReceiptWithUrl }) {
  const [payload, setPayload] = useState<ReceiptControlPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/receipts/${receipt.id}/control`)
      .then(async response => ({ response, result: await response.json().catch(() => ({})) }))
      .then(({ response, result }) => {
        if (cancelled) return;
        setLoading(false);
        if (!response.ok) {
          toast.error(result.error || "Impossible de charger les contrôles.");
          return;
        }
        setPayload(result);
      });
    return () => { cancelled = true; };
  }, [receipt.id]);

  if (loading) {
    return <div className="flex items-center gap-2 border-b border-black/10 px-4 py-3 text-[11px] text-[#9CA3AF]"><Loader2 size={13} className="animate-spin" /> Chargement de l’activité…</div>;
  }
  if (!payload) return null;

  return (
    <div className="max-h-[46%] flex-shrink-0 overflow-y-auto border-b border-black/10 bg-white px-4 py-3">
      <div className="mb-4">
        <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-[#0D1526]"><ShieldCheck size={12} /> Contrôles de la facture</div>
        <div className="mt-2 space-y-2">
          {payload.checks
            .filter(check => check.code !== "automatic_checks_complete" || payload.checks.length === 1)
            .map(check => (
              <div
                key={check.code}
                className={`rounded-lg border px-3 py-2 ${
                  check.severity === "critical"
                    ? "border-red-200 bg-red-50"
                    : check.severity === "warning"
                      ? "border-amber-200 bg-amber-50"
                      : "border-emerald-200 bg-emerald-50"
                }`}
              >
                <div className={`flex items-center gap-1.5 text-[10.5px] font-bold ${
                  check.severity === "critical"
                    ? "text-red-700"
                    : check.severity === "warning"
                      ? "text-amber-700"
                      : "text-emerald-700"
                }`}>
                  {check.severity === "info" ? <ShieldCheck size={11} /> : <AlertCircle size={11} />}
                  {check.title}
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-[#4B5563]">{check.message}</p>
              </div>
            ))}
        </div>
      </div>
      <div>
        <div className="flex items-center gap-1.5 text-[10.5px] font-bold text-[#0D1526]"><Clock3 size={12} /> Activité</div>
        <div className="mt-2 space-y-2 border-l border-[#D8DADF] pl-3">
          {payload.events.length === 0 ? <p className="text-[10px] text-[#9CA3AF]">Aucune activité enregistrée.</p> : payload.events.map(event => (
            <div key={event.id}>
              <p className="text-[10px] font-semibold text-[#4B5563]">{event.message}</p>
              <p className="text-[9px] text-[#9CA3AF]">{new Date(event.created_at).toLocaleString("fr-MA")}{event.actor_label ? ` · ${event.actor_label}` : ""}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── Compte Comptable searchable select ───────────────────────────────────────

function CompteSelect({ value, onChange }: { value: string; onChange: (val: string) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [dropRect, setDropRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = cgncAccounts.find((a) => a.code === value);
  const filtered = query.trim()
    ? cgncAccounts.filter((a) =>
        a.code.startsWith(query) ||
        a.label.toLowerCase().includes(query.toLowerCase())
      )
    : cgncAccounts;

  function handleFocus() {
    if (inputRef.current) {
      const r = inputRef.current.getBoundingClientRect();
      setDropRect({ top: r.bottom + window.scrollY + 4, left: r.left + window.scrollX, width: r.width });
    }
    setQuery("");
    setOpen(true);
  }

  return (
    <div>
      <input
        ref={inputRef}
        className="input text-[12px]"
        placeholder="Sélectionner un compte..."
        value={open ? query : selected ? `${selected.code} — ${selected.label}` : value}
        onFocus={handleFocus}
        onChange={(e) => setQuery(e.target.value)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && dropRect && createPortal(
        <div
          style={{ position: "absolute", top: dropRect.top, left: dropRect.left, width: dropRect.width, zIndex: 9999 }}
          className="bg-white border border-[rgba(0,0,0,0.12)] rounded-lg shadow-xl max-h-48 overflow-y-auto"
        >
          {filtered.length === 0 ? (
            isValidAccountingAccountCode(query, [2, 6]) ? (
              <button type="button" className="w-full px-3 py-2 text-left text-[11.5px] text-gold hover:bg-[#FFFFFF]"
                onMouseDown={(event) => { event.preventDefault(); onChange(query); setOpen(false); setQuery(""); }}>
                Utiliser le compte personnalisé <span className="font-mono font-semibold">{query}</span>
              </button>
            ) : <div className="px-3 py-2 text-[11.5px] text-[#9CA3AF]">Saisissez un compte de classe 2 ou 6 (4 à 12 chiffres)</div>
          ) : filtered.map((a) => (
            <button
              key={a.code}
              type="button"
              className={`w-full text-left px-3 py-2 text-[11.5px] hover:bg-[#FFFFFF] ${a.code === value ? "bg-gold/[0.08]" : ""}`}
              onMouseDown={(e) => { e.preventDefault(); onChange(a.code); setOpen(false); setQuery(""); }}
            >
              <span className="font-mono font-semibold text-gold">{a.code}</span>
              <span className="text-[#6B7280]"> — {a.label}</span>
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

// ─── Pending Receipt Card ─────────────────────────────────────────────────────

interface CardProps {
  receipt: ReceiptWithUrl;
  suppliers: SupplierSummary[];
  originalPurchases: OriginalPurchaseOption[];
  accountingSettings: AccountingSettings;
  form: CardForm;
  saving: boolean;
  savingEdits: boolean;
  hasUnsavedChanges: boolean;
  dismissing: boolean;
  previewing: boolean;
  onFormChange: (field: keyof CardForm, val: string) => void;
  onConfirm: () => void;
  onSave: () => void;
  onIgnore: () => void;
  onPreview: () => void;
  embedded?: boolean;
  expenseNotes?: boolean;
  categoryOptions?: string[];
  embeddedAction?: ReactNode;
}

function SupplierSelect({
  receiptId,
  suppliers,
  value,
  onChange,
  expenseNotes = false,
}: {
  receiptId: string;
  suppliers: SupplierSummary[];
  value: string;
  onChange: (value: string) => void;
  expenseNotes?: boolean;
}) {
  const normalize = (name: string) => name.trim().toLocaleLowerCase("fr").replace(/\s+/g, " ");
  const existingSuppliers = suppliers.filter((supplier) => supplier.receiptIds.some((id) => id !== receiptId));
  const selectedSupplier = existingSuppliers.find((supplier) => supplier.receiptIds.includes(receiptId))
    ?? existingSuppliers.find((supplier) => normalize(supplier.name) === normalize(value));
  const [addingNew, setAddingNew] = useState(() => Boolean(value) && !selectedSupplier);
  const nameInput = useRef<HTMLInputElement>(null);

  function startAddingSupplier() {
    if (nameInput.current) {
      nameInput.current.focus();
      return;
    }
    setAddingNew(true);
    onChange("");
  }

  return (
    <VStack gap={2} className={expenseNotes && addingNew ? "sm:!grid sm:grid-cols-2 sm:[&>p]:col-start-2" : undefined}>
      <HStack gap={2} vAlign="center">
        <select
          className="input h-9 min-w-0 flex-1 py-0"
          value={addingNew ? "__new__" : selectedSupplier?.name ?? ""}
          onChange={(event) => {
            if (event.target.value === "__new__") {
              startAddingSupplier();
              return;
            }
            setAddingNew(false);
            onChange(event.target.value);
          }}
          aria-label={expenseNotes ? "Sélectionner un commerçant ou bénéficiaire" : "Sélectionner un fournisseur"}
        >
          <option value="">{expenseNotes ? "Sélectionner un commerçant…" : "Sélectionner un fournisseur…"}</option>
          {existingSuppliers.map((supplier) => (
            <option key={supplier.key} value={supplier.name}>{supplier.name}</option>
          ))}
          {expenseNotes && <option value="__new__">+ Nouveau commerçant</option>}
          {!expenseNotes && addingNew && <option value="__new__" disabled hidden>Nouveau fournisseur</option>}
        </select>
        {!expenseNotes && (
          <Button
            label="+ Nouveau fournisseur"
            variant="secondary"
            className="workspace-action-filled"
            onClick={startAddingSupplier}
          />
        )}
      </HStack>

      {addingNew && (
        <input
          ref={nameInput}
          className="input h-9 py-0"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={expenseNotes ? "Nom du nouveau commerçant" : "Nom du nouveau fournisseur"}
          aria-label={expenseNotes ? "Nom du nouveau commerçant" : "Nom du nouveau fournisseur"}
          autoFocus={!value}
        />
      )}
      {addingNew && (
        <Text as="p" type="supporting" size="3xs">Ajouté à la liste après enregistrement.</Text>
      )}
    </VStack>
  );
}

function PurchaseTabButton({ receipt }: { receipt: Receipt }) {
  const pathname = usePathname();
  const ocr = receipt.ocr_data;
  const title = `Achat · ${ocr.invoice_number || ocr.receipt_number || ocr.vendor_name || ocr.vendor || receipt.file_name || "Document"}`;
  return <OpenWorkspaceTab href={`${pathname}?document_id=${encodeURIComponent(receipt.id)}`} title={title} />;
}

function ReceiptCard({ receipt: r, suppliers, originalPurchases, accountingSettings, form, saving, savingEdits, hasUnsavedChanges, dismissing, previewing, onFormChange, onConfirm, onSave, onIgnore, onPreview, embedded = false, expenseNotes = false, categoryOptions = ALL_CATS, embeddedAction }: CardProps) {
  const [referenceTime] = useState(() => Date.now());
  const ocr = r.ocr_data;
  const amt = parseFloat(form.amount);
  const isExpense = isNaN(amt) ? true : amt < 0;
  const isAvoir = !expenseNotes && (ocr as any).document_type === "avoir";
  const hasDiscount = Number(form.commercial_discount_amount || 0) > 0 || Number(form.settlement_discount_amount || 0) > 0;
  const [showDiscounts, setShowDiscounts] = useState(hasDiscount);
  const entryPreview = computeReviewAmounts(form, expenseNotes || isAvoir);
  const extractedTtc = Math.abs(Number(ocr.amount_ttc ?? ocr.amount ?? 0));
  const extractedTva = Math.abs(Number(ocr.tva_amount ?? ocr.tax_amount ?? 0));
  const categoryAccounts = expenseNotes ? expenseNoteCategoryToCompte : categoryToCompte;
  const expenseAccount = form.compte_comptable || categoryAccounts[form.category] || (expenseNotes ? "" : "6111");
  const expenseLabel = cgncAccounts.find((account) => account.code === expenseAccount)?.label ?? (expenseNotes ? "Compte à sélectionner" : "Compte de charge");
  const creditNoteCounterpartAccount = supplierCreditNoteCounterpartAccount(
    form.credit_note_adjustment_type,
    expenseAccount,
    accountingSettings,
  );

  useEffect(() => {
    if (hasDiscount) setShowDiscounts(true);
  }, [hasDiscount]);

  return (
    <div
      className={`bg-white overflow-hidden transition-all duration-300 ${embedded ? "min-h-full" : ""}`}
      style={{
        boxShadow: embedded ? "none" : "0 1px 3px rgba(0,0,0,0.06)",
        border: embedded ? "none" : isAvoir ? "1px solid rgba(124,58,237,0.3)" : "1px solid rgba(0,0,0,0.20)",
        borderRadius: embedded ? 0 : "12px",
        transform: dismissing ? `translateX(${isExpense ? "-100%" : "100%"})` : "translateX(0)",
        opacity: dismissing ? 0 : 1,
        position: "relative",
      }}
    >
      {isAvoir && (
        <div className="px-4 pt-3 pb-0">
          <span className={`${invoiceStatusText} text-violet-700`}>
            Avoir fournisseur détecté
          </span>
        </div>
      )}
      {embedded && embeddedAction && (
        <div className="absolute right-4 top-4 z-10">
          {embeddedAction}
        </div>
      )}
      {!embedded && (
        <button
          onClick={onPreview}
          className={`absolute top-4 right-4 flex items-center gap-1 text-[12px] border rounded-md transition-colors ${
            previewing
              ? "bg-gold/[0.12] text-gold border-gold/[0.3]"
              : "bg-white text-[#6B7280] border-[rgba(0,0,0,0.15)] hover:bg-[#FFFFFF]"
          }`}
          style={{ padding: "4px 10px" }}
        >
          <Eye size={12} /> Vérifier
        </button>
      )}

      <div className="flex items-start gap-3 px-4 pt-4 pb-3">
        <div className={`min-w-0 flex-1 ${embedded ? "pr-12" : "pr-20"}`}>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex min-w-0 items-center gap-2">
              <SourceBadge receipt={r} expenseNotes={expenseNotes} />
              <span className="text-[13.5px] font-bold text-[#1A1A2E] truncate">
                {form.supplier || r.file_name || (expenseNotes ? "Note de frais sans titre" : "Facture sans titre")}
              </span>
            </div>
            {!embedded && <PurchaseTabButton receipt={r} />}
            <ConfidenceBadge confidence={ocr.confidence} overallConfidence={(ocr as any).overall_confidence} />
            <ControlBadge checks={r.control_checks} />
            <ApprovalBadge status={r.approval_status} />
          </div>
          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
            {ocr.date && <span className="text-[11px] text-[#9CA3AF]">{fmtDate(ocr.date)}</span>}
            {ocr.receipt_number && <span className="text-[11px] text-[#9CA3AF]">#{ocr.receipt_number}</span>}
            {(ocr as any).email_from && (
              <span className="text-[10.5px] text-[#9CA3AF] truncate max-w-[200px]">
                De : {(ocr as any).email_from}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 px-4 pb-4 lg:grid-cols-6">
        <div className="col-span-2 lg:col-span-6">
          <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.5px] text-[#9CA3AF]">{expenseNotes ? "Commerçant / bénéficiaire" : "Fournisseur"}</label>
          <SupplierSelect
            receiptId={r.id}
            suppliers={suppliers}
            value={form.supplier}
            onChange={(value) => onFormChange("supplier", value)}
            expenseNotes={expenseNotes}
          />
        </div>

        <div className="lg:col-span-3">
          <label className="text-[10px] font-semibold text-[#9CA3AF] uppercase tracking-[0.5px] mb-1 block">{expenseNotes || isAvoir ? "Montant TTC net (MAD)" : "Montant HT brut (MAD)"}</label>
          <div className="relative">
            <input
              type="number" step="0.01"
              className={`input pr-8 font-semibold ${isExpense ? "text-[#DC2626]" : "text-[#059669]"}`}
              value={expenseNotes ? form.amount : form.amount.replace(/^-/, "")}
              onChange={(e) => {
                const value = expenseNotes ? e.target.value : e.target.value.replace(/^-/, "");
                const keepExpenseSign = isExpense || form.amount.startsWith("-");
                onFormChange("amount", !expenseNotes && keepExpenseSign && value ? `-${value}` : value);
              }}
            />
            {expenseNotes && (
              <span className={`absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold ${isExpense ? "text-[#DC2626]" : "text-[#059669]"}`}>
                {isExpense ? "−" : "+"}
              </span>
            )}
          </div>
          {!expenseNotes && !isAvoir && Number.isFinite(amt) && amt !== 0 && (
            <div className="mt-1 text-[10px] text-[#6B7280]">
              TTC calculé : {fmt(entryPreview.totalTtc)} MAD
              {extractedTtc > 0 && Math.abs(extractedTtc - entryPreview.totalTtc) > 0.01 && (
                <span className="ml-1 text-[#B45309]">· TTC lu sur la facture : {fmt(extractedTtc)} MAD</span>
              )}
              {extractedTva > 0 && Math.abs(extractedTva - entryPreview.tvaAmount) > 0.01 && (
                <span className="ml-1 text-[#B45309]">· TVA lue sur la facture : {fmt(extractedTva)} MAD</span>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-3">
          <label className="text-[10px] font-semibold text-[#9CA3AF] uppercase tracking-[0.5px] mb-1 block">Date</label>
          <input type="date" className="input" value={form.date} onChange={(e) => onFormChange("date", e.target.value)} />
        </div>

        <div className="lg:col-span-3">
          <label className="text-[10px] font-semibold text-[#9CA3AF] uppercase tracking-[0.5px] mb-1 block flex items-center gap-1">
            Échéance
            {form.due_date && (() => {
              const days = Math.ceil((new Date(form.due_date).getTime() - referenceTime) / 86400000);
              if (days < 0) return <span className="text-[9px] font-bold text-[#DC2626]">En retard</span>;
              if (days <= 7) return <span className="text-[9px] font-bold text-[#D97706]">{days}j</span>;
              return null;
            })()}
          </label>
          <input
            type="date"
            className={`input ${form.due_date && Math.ceil((new Date(form.due_date).getTime() - referenceTime) / 86400000) < 0 ? "border-[#FCA5A5]" : form.due_date && Math.ceil((new Date(form.due_date).getTime() - referenceTime) / 86400000) <= 7 ? "border-[#FDE68A] bg-[#FFFBEB]" : ""}`}
            value={form.due_date}
            onChange={(e) => onFormChange("due_date", e.target.value)}
          />
        </div>

        <div className="lg:col-span-3">
          <label className="text-[10px] font-semibold text-[#9CA3AF] uppercase tracking-[0.5px] mb-1 block">Description</label>
          <input className="input" value={form.description} onChange={(e) => onFormChange("description", e.target.value)} placeholder="Description de la dépense" />
        </div>

        <div className="lg:col-span-2">
          <label className="text-[10px] font-semibold text-[#9CA3AF] uppercase tracking-[0.5px] mb-1 block">Catégorie</label>
          <select className="input" value={form.category} onChange={(e) => onFormChange("category", e.target.value)}>
            {categoryOptions.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>

        <div className="lg:col-span-2">
          <label className="text-[10px] font-semibold text-[#9CA3AF] uppercase tracking-[0.5px] mb-1 block">TVA</label>
          <select className="input" value={form.tva_rate} onChange={(e) => onFormChange("tva_rate", e.target.value)}>
            {TVA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>

        {!isAvoir && (
          <div className="col-span-2 lg:col-span-6">
            {!showDiscounts ? (
              <button
                type="button"
                aria-expanded="false"
                aria-controls={`purchase-discounts-${r.id}`}
                onClick={() => setShowDiscounts(true)}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6B7280] transition-colors hover:text-gold"
              >
                <Plus size={13} /> Ajouter une réduction ou un escompte
              </button>
            ) : (
              <div id={`purchase-discounts-${r.id}`} className="rounded-lg border border-[rgba(0,0,0,0.10)] bg-[#FFFFFF] p-3">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold text-[#4B5563]">Réduction ou escompte</div>
                    <div className="mt-0.5 text-[9.5px] text-[#8A909B]">Montants hors taxes figurant sur la facture fournisseur.</div>
                  </div>
                  <button
                    type="button"
                    aria-expanded="true"
                    aria-controls={`purchase-discounts-${r.id}`}
                    onClick={() => setShowDiscounts(false)}
                    className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#8A909B] transition-colors hover:text-[#4B5563]"
                  >
                    Masquer <ChevronDown size={12} className="rotate-180" />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.5px] text-[#9CA3AF]">Type de réduction commerciale</label>
                    <select className="input" value={form.commercial_discount_type} onChange={(e) => onFormChange("commercial_discount_type", e.target.value)}>
                      <option value="remise_commerciale">Remise commerciale</option>
                      <option value="rabais">Rabais</option>
                      <option value="reduction">Réduction</option>
                      <option value="ristourne">Ristourne</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.5px] text-[#9CA3AF]">Réduction commerciale HT</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="input"
                      value={form.commercial_discount_amount}
                      onChange={(e) => onFormChange("commercial_discount_amount", e.target.value)}
                      placeholder="0,00"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.5px] text-[#9CA3AF]">Escompte de règlement HT</label>
                    <input type="number" min="0" step="0.01" className="input" value={form.settlement_discount_amount} onChange={(e) => onFormChange("settlement_discount_amount", e.target.value)} placeholder="0,00" />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {isAvoir && (
          <>
            <div className="col-span-2 lg:col-span-3">
              <label className="text-[10px] font-semibold text-[#9CA3AF] uppercase tracking-[0.5px] mb-1 block">Facture d’origine</label>
              <select
                className="input"
                value={form.linked_purchase_receipt_id}
                onChange={(event) => {
                  const purchase = originalPurchases.find(item => item.id === event.target.value);
                  onFormChange("linked_purchase_receipt_id", event.target.value);
                  if (purchase) onFormChange("compte_comptable", purchase.account);
                }}
              >
                <option value="">Aucune facture liée</option>
                {originalPurchases.map(purchase => (
                  <option key={purchase.id} value={purchase.id}>
                    {purchase.reference} — {purchase.supplier} — {purchase.date}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2 lg:col-span-3">
              <label className="text-[10px] font-semibold text-[#9CA3AF] uppercase tracking-[0.5px] mb-1 block">Nature comptable</label>
              <select
                className="input"
                value={form.credit_note_adjustment_type}
                onChange={(event) => onFormChange("credit_note_adjustment_type", event.target.value)}
              >
                {SUPPLIER_CREDIT_NOTE_TYPES.map(item => (
                  <option key={item.value} value={item.value}>{item.label}</option>
                ))}
              </select>
            </div>
          </>
        )}

        <div className="col-span-2 lg:col-span-6">
          <label className="text-[10px] font-semibold text-[#9CA3AF] uppercase tracking-[0.5px] mb-1 block">{isAvoir ? "Compte d’achat ou d’immobilisation d’origine" : "Compte comptable"}</label>
          <CompteSelect value={form.compte_comptable} onChange={(val) => onFormChange("compte_comptable", val)} />
        </div>
      </div>

      {!isAvoir && (
        <div className="mx-4 mb-4 rounded-lg border border-[rgba(0,0,0,0.10)] bg-[#FFFFFF] px-3 py-2.5">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.5px] text-[#9CA3AF]">Calcul de la facture</div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] sm:grid-cols-3 lg:grid-cols-6">
            <div><span className="block text-[#8A909B]">HT brut</span><span className="font-semibold text-[#1A1A2E]">{fmt(entryPreview.grossHt)} MAD</span></div>
            <div><span className="block text-[#8A909B]">− Réduction</span><span className="font-semibold text-[#7C3AED]">{fmt(entryPreview.commercialDiscountAmount)} MAD</span></div>
            <div><span className="block text-[#8A909B]">= Net commercial HT</span><span className="font-semibold text-[#1A1A2E]">{fmt(entryPreview.totalHt)} MAD</span></div>
            <div><span className="block text-[#8A909B]">− Escompte</span><span className="font-semibold text-gold">{fmt(entryPreview.settlementDiscountAmount)} MAD</span></div>
            <div><span className="block text-[#8A909B]">+ TVA</span><span className="font-semibold text-[#1A1A2E]">{fmt(entryPreview.tvaAmount)} MAD</span></div>
            <div><span className="block text-[#8A909B]">= TTC net</span><span className="font-bold text-[#059669]">{fmt(entryPreview.totalTtc)} MAD</span></div>
          </div>
        </div>
      )}

      {!isAvoir && (
        <div className="mx-4 mb-4">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.5px] text-[#9CA3AF]">Aperçu de l’écriture créée</div>
          <div className="overflow-x-auto rounded-lg border border-[rgba(0,0,0,0.10)]">
            <table className="w-full min-w-[520px] text-[11px]">
              <thead className="bg-white text-[9.5px] uppercase tracking-wide text-[#9CA3AF]">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Compte</th>
                  <th className="px-3 py-2 text-left font-semibold">Libellé</th>
                  <th className="px-3 py-2 text-right font-semibold">Débit</th>
                  <th className="px-3 py-2 text-right font-semibold">Crédit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                <tr>
                  <td className="px-3 py-2 font-mono font-semibold text-[#1A1A2E]">{expenseAccount}</td>
                  <td className="px-3 py-2 text-[#4B5563]">{expenseLabel}</td>
                  <td className="px-3 py-2 text-right font-semibold">{fmt(entryPreview.totalHt)} MAD</td>
                  <td className="px-3 py-2 text-right text-[#9CA3AF]">—</td>
                </tr>
                {entryPreview.tvaAmount > 0 && (
                  <tr>
                    <td className="px-3 py-2 font-mono font-semibold text-[#1A1A2E]">3455</td>
                    <td className="px-3 py-2 text-[#4B5563]">État TVA récupérable</td>
                    <td className="px-3 py-2 text-right font-semibold">{fmt(entryPreview.tvaAmount)} MAD</td>
                    <td className="px-3 py-2 text-right text-[#9CA3AF]">—</td>
                  </tr>
                )}
                {entryPreview.settlementDiscountAmount > 0 && (
                  <tr>
                    <td className="px-3 py-2 font-mono font-semibold text-[#1A1A2E]">7386</td>
                    <td className="px-3 py-2 text-[#4B5563]">Escompte obtenu</td>
                    <td className="px-3 py-2 text-right text-[#9CA3AF]">—</td>
                    <td className="px-3 py-2 text-right font-semibold">{fmt(entryPreview.settlementDiscountAmount)} MAD</td>
                  </tr>
                )}
                <tr>
                  <td className="px-3 py-2 font-mono font-semibold text-[#1A1A2E]">4411</td>
                  <td className="px-3 py-2 text-[#4B5563]">Fournisseurs</td>
                  <td className="px-3 py-2 text-right text-[#9CA3AF]">—</td>
                  <td className="px-3 py-2 text-right font-semibold">{fmt(entryPreview.totalTtc)} MAD</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-1.5 text-[9.5px] leading-relaxed text-[#8A909B]">
            La réduction commerciale est intégrée au montant net du compte d’achat ; elle ne crée pas de ligne comptable distincte. L’escompte de règlement est comptabilisé séparément.
          </p>
        </div>
      )}

      {isAvoir && (
        <div className="mx-4 mb-4">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.5px] text-[#9CA3AF]">Aperçu de l’écriture créée</div>
          <div className="overflow-x-auto rounded-lg border border-[rgba(0,0,0,0.10)]">
            <table className="w-full min-w-[520px] text-[11px]">
              <thead className="bg-white text-[9.5px] uppercase tracking-wide text-[#9CA3AF]">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Compte</th>
                  <th className="px-3 py-2 text-left font-semibold">Libellé</th>
                  <th className="px-3 py-2 text-right font-semibold">Débit</th>
                  <th className="px-3 py-2 text-right font-semibold">Crédit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                <tr>
                  <td className="px-3 py-2 font-mono font-semibold text-[#1A1A2E]">{accountingSettings.supplierAccount}</td>
                  <td className="px-3 py-2 text-[#4B5563]">Fournisseurs</td>
                  <td className="px-3 py-2 text-right font-semibold">{fmt(entryPreview.totalTtc)} MAD</td>
                  <td className="px-3 py-2 text-right text-[#9CA3AF]">—</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-mono font-semibold text-[#1A1A2E]">{creditNoteCounterpartAccount}</td>
                  <td className="px-3 py-2 text-[#4B5563]">Contrepartie de l’avoir</td>
                  <td className="px-3 py-2 text-right text-[#9CA3AF]">—</td>
                  <td className="px-3 py-2 text-right font-semibold">{fmt(entryPreview.totalHt)} MAD</td>
                </tr>
                {entryPreview.tvaAmount > 0 && (
                  <tr>
                    <td className="px-3 py-2 font-mono font-semibold text-[#1A1A2E]">{accountingSettings.recoverableTvaAccount}</td>
                    <td className="px-3 py-2 text-[#4B5563]">TVA récupérable annulée</td>
                    <td className="px-3 py-2 text-right text-[#9CA3AF]">—</td>
                    <td className="px-3 py-2 text-right font-semibold">{fmt(entryPreview.tvaAmount)} MAD</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className={`flex items-center justify-end gap-2 px-4 pb-4 ${embedded ? "sticky bottom-0 z-10 border-t border-black/10 bg-white pt-3 shadow-[0_-8px_20px_rgba(13,21,38,0.06)]" : ""}`}>
        <button
          onClick={onIgnore}
          className="rounded-md border border-black/15 bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[#6B7280] transition-colors hover:bg-[#F3F4F6] hover:text-[#374151]"
        >
          Ignorer
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saving || savingEdits || !hasUnsavedChanges}
          className="inline-flex items-center gap-1 rounded-md border border-black/15 bg-[#F9FAFB] px-2.5 py-1.5 text-[11.5px] font-medium text-[#4B5563] transition-colors hover:bg-[#E5E7EB] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {savingEdits ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle size={12} />}
          {savingEdits ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button
          onClick={onConfirm}
          disabled={saving || savingEdits || (isAvoir
            ? !form.amount || !form.supplier || !isValidAccountingAccountCode(form.compte_comptable, [2, 6])
            : !form.description || !form.amount || (expenseNotes && !form.compte_comptable))}
          className="inline-flex items-center gap-1 rounded-md border border-[#0D1526] bg-[#0D1526] px-2.5 py-1.5 text-[11.5px] font-semibold text-white transition-colors hover:bg-[#1C2940] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving
            ? <Loader2 size={12} className="animate-spin" />
            : isAvoir ? "Comptabiliser l'avoir" : "Confirmer"}
        </button>
      </div>
    </div>
  );
}

// ─── Ignored Card ─────────────────────────────────────────────────────────────

function ProcessedCard({
  receipt: r,
  expenseNotes,
  previewing,
  deleting,
  onRecover,
  onDelete,
  onPreview,
}: {
  receipt: ReceiptWithUrl;
  expenseNotes: boolean;
  previewing: boolean;
  deleting: boolean;
  onRecover?: () => void;
  onDelete?: () => void;
  onPreview: () => void;
}) {
  const ocr = r.ocr_data;
  const amt = typeof ocr.amount === "number" ? ocr.amount : null;

  return (
    <div className="bg-white border border-[rgba(0,0,0,0.07)] rounded-xl px-4 py-3 flex items-center gap-3" style={{ boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex min-w-0 items-center gap-2">
            <SourceBadge receipt={r} expenseNotes={expenseNotes} />
            <span className="text-[12.5px] font-medium text-[#1A1A2E] truncate">
              {ocr.vendor_name ?? ocr.vendor ?? r.file_name ?? "Facture"}
            </span>
          </div>
          <ControlBadge checks={r.control_checks} />
          <ApprovalBadge status={r.approval_status} />
        </div>
        <div className="flex items-center gap-2 mt-0.5">
          {ocr.date && <span className="text-[10.5px] text-[#9CA3AF]">{fmtDate(ocr.date)}</span>}
          {ocr.category && <span className="text-[10.5px] text-[#9CA3AF]">{ocr.category}</span>}
        </div>
      </div>

      {amt != null && (
        <span className={`text-[12.5px] font-bold flex-shrink-0 ${amt < 0 ? "text-[#DC2626]" : "text-[#059669]"}`}>
          {amt < 0 ? "−" : "+"}{fmt(amt)} MAD
        </span>
      )}

      <span className={`${invoiceStatusText} shrink-0 text-[#6B7280]`}>Ignoré</span>
      <PurchaseTabButton receipt={r} />

      <button
        onClick={onPreview}
        title="Aperçu du document"
        className={`flex-shrink-0 w-7 h-7 flex items-center justify-center rounded-lg border transition-colors ${
          previewing
            ? "bg-gold/[0.12] text-gold border-gold/[0.3]"
            : "text-[#6B7280] border-[rgba(0,0,0,0.1)] hover:text-gold hover:border-gold hover:bg-gold/[0.06]"
        }`}
      >
        <Eye size={13} />
      </button>

      {onRecover && (
        <button onClick={onRecover} disabled={deleting} className="text-[11px] text-gold hover:underline flex-shrink-0 disabled:opacity-50">
          Récupérer
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          data-permission="document:delete"
          onClick={onDelete}
          disabled={deleting}
          title="Supprimer définitivement"
          aria-label="Supprimer définitivement la facture"
          className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-[#9CA3AF] transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
        >
          {deleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
        </button>
      )}
    </div>
  );
}
