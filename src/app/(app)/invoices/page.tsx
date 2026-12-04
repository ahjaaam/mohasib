"use client";

import DocumentStatusBadge from "@/components/DocumentStatusBadge";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Popover } from "@astryxdesign/core/Popover";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";

import { useWorkspaceState } from "@/hooks/useWorkspaceState";
import OpenWorkspaceTab from "@/components/OpenWorkspaceTab";

import { useEffect, useMemo, useState, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Link from "next/link";
import toast from "react-hot-toast";
import { translateError } from "@/lib/errors";
import { Loader2, Plus, CheckCircle2, Send, Square, SquareCheck, Trash2, ThumbsDown, Upload, MoreHorizontal } from "lucide-react";
import type { Invoice, InvoiceStatus, DevisStatus } from "@/types";
import { usePlanEntitlements } from "@/hooks/usePlanEntitlements";
import { useAccountOwnerId } from "@/hooks/useAccountOwner";
import { useGlobalPeriod } from "@/hooks/useGlobalPeriod";
import SortableTh, { compareValues, nextSort, type SortDirection } from "@/components/SortableTh";
import TableBulkActions from "@/components/TableBulkActions";
import TableSelectionCheckbox from "@/components/TableSelectionCheckbox";
import BulkInvoiceImportModal from "./BulkInvoiceImportModal";
import NewInvoiceDrawer from "./new/NewInvoiceDrawer";
import { finalizeDraftCreditNote, finalizeDraftInvoice } from "@/lib/invoice-booking-client";
import { canPermanentlyDeleteInvoice } from "@/lib/invoice-accounting-lifecycle";
import { invoiceVatBreakdown } from "@/lib/tva-invoice-aggregation";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import { isMissingDatabaseColumn } from "@/lib/schema-compatibility";

// ── Helpers ────────────────────────────────────────────────────────────────────

function fmt(n: number) {
  return n.toLocaleString("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " MAD";
}
function fmtDate(d: string) {
  return new Date(d).toLocaleDateString("fr-MA");
}

async function sendInvoiceEmail(invoiceId: string, savedEmail?: string | null) {
  let recipientEmail = savedEmail?.trim() ?? "";
  if (!recipientEmail) {
    recipientEmail = window.prompt(
      "Aucun email n'est enregistré pour ce client. Saisissez l'adresse du destinataire :",
      "",
    )?.trim() ?? "";
    if (!recipientEmail) return false;
  }

  const response = await fetch(`/api/invoices/${invoiceId}/send-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recipientEmail }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result.message || result.error || "Erreur d'envoi email");
  }
  return "Email envoyé avec succès";
}

// ── Types ──────────────────────────────────────────────────────────────────────

type TabKey = "all" | InvoiceStatus | DevisStatus;

type InvoiceExt = Invoice & {
  recurring_source_invoice_id?: string | null;
  project_billing_project_id?: string | null;
  montant_recu?: number;
  montant_paye?: number;
  reste_a_payer?: number | null;
  source_document_id?: string | null;
  import_source?: string | null;
};

type InvoiceSortKey = "number" | "client" | "object" | "subtotal" | "tva" | "total" | "date" | "due" | "status";

// ── Constants ──────────────────────────────────────────────────────────────────

const TABS: { key: TabKey; label: string }[] = [
  { key: "all",                label: "Toutes" },
  { key: "sent",               label: "Émises" },
  { key: "paid",               label: "Payées" },
  { key: "overdue",            label: "En retard" },
  { key: "draft",              label: "Brouillons" },
];

const DEVIS_TABS: { key: TabKey; label: string }[] = [
  { key: "all",      label: "Tous" },
  { key: "brouillon", label: "Brouillons" },
  { key: "envoyé",   label: "Envoyés" },
  { key: "accepté",  label: "Acceptés" },
  { key: "refusé",   label: "Refusés" },
];

// ── Invoice context menu ───────────────────────────────────────────────────────

type MenuItem = { label: string; href?: string; action?: () => void; red?: boolean };

function InvoiceMenu({ inv, onDelete, basePath, isAvoir, canCreateAvoir }: {
  inv: InvoiceExt;
  onDelete: (id: string) => void;
  basePath: string;
  isAvoir?: boolean;
  canCreateAvoir: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [waLoading, setWaLoading] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handle(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node) &&
          btnRef.current && !btnRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [open]);

  function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (open) { setOpen(false); return; }
    const rect = btnRef.current!.getBoundingClientRect();
    const DROPDOWN_H = 280;
    const DROPDOWN_W = 215;
    const spaceBelow = window.innerHeight - rect.bottom;
    setPos({
      top: spaceBelow < DROPDOWN_H ? rect.top - DROPDOWN_H : rect.bottom + 4,
      left: Math.max(8, rect.right - DROPDOWN_W),
    });
    setOpen(true);
  }

  async function handleEmail() {
    setOpen(false); setEmailLoading(true);
    try {
      const sent = await sendInvoiceEmail(inv.id, inv.clients?.billing_email ?? inv.clients?.email);
      if (sent) toast.success(sent);
    } catch (error: any) {
      toast.error(error.message || "Erreur d'envoi. Vérifiez votre connexion.", { duration: 5000 });
    }
    finally { setEmailLoading(false); }
  }

  async function handleWhatsApp() {
    setOpen(false); setWaLoading(true);
    try {
      const res = await fetch(`/api/invoices/${inv.id}/pdf`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      const { whatsappUrl } = await res.json();
      window.open(whatsappUrl, "_blank");
      toast.success("WhatsApp ouvert");
    } catch (err: any) { toast.error(translateError(err), { duration: 5000 }); }
    finally { setWaLoading(false); }
  }

  async function handlePdf() {
    setOpen(false);
    try {
      const res = await fetch(`/api/invoices/${inv.id}/pdf`);
      if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const match = (res.headers.get("content-disposition") ?? "").match(/filename="([^"]+)"/);
      a.href = url;
      a.download = match ? match[1] : `facture-${inv.invoice_number}.pdf`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
    } catch (e: any) { toast.error(translateError(e)); }
  }

  function handleRelance() {
    setOpen(false);
    const phone = (inv as any).clients?.phone?.replace(/\D/g, "");
    if (!phone) { toast.error("Numéro de téléphone du client manquant"); return; }
    const msg = encodeURIComponent(`Bonjour, je vous relance concernant la facture ${inv.invoice_number} d'un montant de ${fmt(Number(inv.total))}. Merci de procéder au règlement.`);
    window.open(`https://wa.me/${phone}?text=${msg}`, "_blank");
  }

  const createAvoir: MenuItem = {
    label: "Créer un avoir",
    href: `${basePath}/avoirs/nouveau?linked=${inv.id}`,
  };

  const itemsByStatus: Record<string, MenuItem[]> = {
    draft: [
      inv.project_billing_project_id
        ? { label: "Voir la facture", href: `${basePath}/${inv.id}` }
        : { label: "Modifier", href: `${basePath}/${inv.id}/modifier` },
      { label: "Télécharger PDF", action: handlePdf },
      ...(inv.recurring_source_invoice_id || inv.project_billing_project_id ? [] : [
        { label: "Envoyer par WhatsApp", action: handleWhatsApp },
        { label: "Envoyer par email", action: handleEmail },
      ]),
      { label: "Supprimer", action: () => { setOpen(false); onDelete(inv.id); }, red: true },
    ],
    sent: [
      { label: "Voir la facture", href: `${basePath}/${inv.id}` },
      { label: "Télécharger PDF", action: handlePdf },
      { label: "Envoyer par WhatsApp", action: handleWhatsApp },
      { label: "Envoyer par email", action: handleEmail },
      { label: "Enregistrer un paiement", href: `${basePath}/${inv.id}` },
      createAvoir,
      { label: "Supprimer", action: () => { setOpen(false); onDelete(inv.id); }, red: true },
    ],
    partiellement_payee: [
      { label: "Voir la facture", href: `${basePath}/${inv.id}` },
      { label: "Télécharger PDF", action: handlePdf },
      { label: "Envoyer par WhatsApp", action: handleWhatsApp },
      { label: "Envoyer par email", action: handleEmail },
      { label: "Enregistrer un paiement", href: `${basePath}/${inv.id}` },
      createAvoir,
      { label: "Supprimer", action: () => { setOpen(false); onDelete(inv.id); }, red: true },
    ],
    paid: [
      { label: "Voir la facture", href: `${basePath}/${inv.id}` },
      { label: "Télécharger PDF", action: handlePdf },
      { label: "Envoyer par WhatsApp", action: handleWhatsApp },
      { label: "Envoyer par email", action: handleEmail },
      createAvoir,
      { label: "Supprimer", action: () => { setOpen(false); onDelete(inv.id); }, red: true },
    ],
    overdue: [
      { label: "Voir la facture", href: `${basePath}/${inv.id}` },
      { label: "Télécharger PDF", action: handlePdf },
      { label: "Envoyer par WhatsApp", action: handleWhatsApp },
      { label: "Envoyer par email", action: handleEmail },
      { label: "Enregistrer un paiement", href: `${basePath}/${inv.id}` },
      { label: "Relancer le client", action: handleRelance },
      createAvoir,
      { label: "Supprimer", action: () => { setOpen(false); onDelete(inv.id); }, red: true },
    ],
    cancelled: [
      { label: "Voir la facture", href: `${basePath}/${inv.id}` },
      { label: "Supprimer", action: () => { setOpen(false); onDelete(inv.id); }, red: true },
    ],
  };

  const AVOIR_EXCLUDED = ["Enregistrer un paiement", "Créer un avoir"];
  const canDelete = canPermanentlyDeleteInvoice(inv.status, (inv as any).invoice_type);
  const items = (itemsByStatus[inv.status as string] ?? itemsByStatus.sent)
    .filter((item) =>
      (!isAvoir || !AVOIR_EXCLUDED.includes(item.label))
      && (canCreateAvoir || item.label !== "Créer un avoir")
      && (item.label !== "Supprimer" || canDelete));
  if (isAvoir) {
    items.forEach((item) => {
      if (item.label === "Voir la facture") item.label = "Voir l’avoir";
    });
  }
  if (inv.source_document_id) {
    items.unshift({
      label: "Document original",
      action: () => {
        setOpen(false);
        window.open(`/api/archive/documents/${inv.source_document_id}/content`, "_blank", "noopener,noreferrer");
      },
    });
  }
  const permissionFor = (label: string) => label === "Supprimer"
    ? "invoice:delete"
    : label.startsWith("Envoyer") || label === "Relancer le client"
      ? "invoice:send"
      : ["Modifier", "Enregistrer un paiement", "Créer un avoir"].includes(label)
        ? "invoice:create"
        : undefined;

  return (
    <>
      <div className="flex justify-end">
        <button
          ref={btnRef}
          onClick={toggle}
          disabled={waLoading || emailLoading}
          className="flex items-center justify-center w-7 h-7 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#1A1A2E] transition-colors text-[18px] leading-none"
        >
          {(waLoading || emailLoading) ? <Loader2 size={13} className="animate-spin" /> : "⋯"}
        </button>
      </div>

      {open && (
        <div
          ref={menuRef}
          className="py-1"
          style={{
            position: "fixed",
            top: pos.top,
            left: pos.left,
            zIndex: 9999,
            minWidth: "215px",
            background: "white",
            border: "1px solid rgba(0,0,0,0.08)",
            borderRadius: "8px",
            boxShadow: "0 4px 12px rgba(0,0,0,0.1)",
          }}
        >
          {items.map((item) =>
            item.href ? (
              <Link
                key={item.label}
                href={item.href}
                data-permission={permissionFor(item.label)}
                onClick={() => setOpen(false)}
                className="block px-4 py-2 text-[13px] text-[#1A1A2E] hover:bg-[#FFFFFF] transition-colors"
              >
                {item.label}
              </Link>
            ) : (
              <button
                key={item.label}
                data-permission={permissionFor(item.label)}
                onClick={item.action}
                className="w-full text-left px-4 py-2 text-[13px] hover:bg-[#FFFFFF] transition-colors"
                style={{ color: item.red ? "#DC2626" : "#1A1A2E" }}
              >
                {item.label}
              </button>
            )
          )}
        </div>
      )}
    </>
  );
}

// ── Devis context menu ─────────────────────────────────────────────────────────

function DevisMenu({ inv, onDelete, onAccept, onRefuse, onConvert }: {
  inv: InvoiceExt;
  onDelete: (id: string) => void;
  onAccept: (id: string) => void;
  onRefuse: (id: string) => void;
  onConvert: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [waLoading, setWaLoading] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handle(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node) &&
          btnRef.current && !btnRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [open]);

  function toggle(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (open) { setOpen(false); return; }
    const rect = btnRef.current!.getBoundingClientRect();
    const DROPDOWN_H = 260;
    const DROPDOWN_W = 215;
    const spaceBelow = window.innerHeight - rect.bottom;
    setPos({
      top: spaceBelow < DROPDOWN_H ? rect.top - DROPDOWN_H : rect.bottom + 4,
      left: Math.max(8, rect.right - DROPDOWN_W),
    });
    setOpen(true);
  }

  async function handleWhatsApp() {
    setOpen(false); setWaLoading(true);
    try {
      const res = await fetch(`/api/invoices/${inv.id}/pdf`, { method: "POST" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      const { whatsappUrl } = await res.json();
      window.open(whatsappUrl, "_blank");
      toast.success("WhatsApp ouvert");
    } catch (err: any) { toast.error(translateError(err), { duration: 5000 }); }
    finally { setWaLoading(false); }
  }

  async function handleEmail() {
    setOpen(false); setEmailLoading(true);
    try {
      const sent = await sendInvoiceEmail(inv.id, inv.clients?.email);
      if (sent) toast.success(sent);
    } catch (error: any) {
      toast.error(error.message || "Erreur d'envoi. Vérifiez votre connexion.", { duration: 5000 });
    }
    finally { setEmailLoading(false); }
  }

  async function handlePdf() {
    setOpen(false);
    try {
      const res = await fetch(`/api/invoices/${inv.id}/pdf`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const match = (res.headers.get("content-disposition") ?? "").match(/filename="([^"]+)"/);
      a.href = url;
      a.download = match ? match[1] : `devis-${inv.invoice_number}.pdf`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
    } catch (e: any) { toast.error(translateError(e)); }
  }

  const devisStatus = (inv as any).devis_status as string;

  type DItem = { label: string; action: () => void; red?: boolean; green?: boolean };
  const items: DItem[] = [
    { label: "Modifier", action: () => { setOpen(false); window.location.href = `/factures/${inv.id}/modifier`; } },
    { label: "Télécharger PDF", action: handlePdf },
    { label: "Envoyer par WhatsApp", action: handleWhatsApp },
    { label: "Envoyer par email", action: handleEmail },
    ...(devisStatus !== "accepté" && devisStatus !== "refusé" ? [
      { label: "Marquer comme accepté", action: () => { setOpen(false); onAccept(inv.id); }, green: true },
      { label: "Marquer comme refusé", action: () => { setOpen(false); onRefuse(inv.id); }, red: true },
    ] : []),
    ...(devisStatus === "accepté" ? [
      { label: "Convertir en facture", action: () => { setOpen(false); onConvert(inv.id); }, green: true },
    ] : []),
    { label: "Supprimer", action: () => { setOpen(false); onDelete(inv.id); }, red: true },
  ];
  const permissionFor = (label: string) => label === "Supprimer"
    ? "invoice:delete"
    : label.startsWith("Envoyer")
      ? "invoice:send"
      : ["Modifier", "Marquer comme accepté", "Marquer comme refusé", "Convertir en facture"].includes(label)
        ? "invoice:create"
        : undefined;

  return (
    <>
      <div className="flex justify-end">
        <button
          ref={btnRef}
          onClick={toggle}
          disabled={waLoading || emailLoading}
          className="flex items-center justify-center w-7 h-7 rounded-lg text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#1A1A2E] transition-colors text-[18px] leading-none"
        >
          {(waLoading || emailLoading) ? <Loader2 size={13} className="animate-spin" /> : "⋯"}
        </button>
      </div>
      {open && (
        <div
          ref={menuRef}
          className="py-1"
          style={{ position: "fixed", top: pos.top, left: pos.left, zIndex: 9999, minWidth: "215px", background: "white", border: "1px solid rgba(0,0,0,0.08)", borderRadius: "8px", boxShadow: "0 4px 12px rgba(0,0,0,0.1)" }}
        >
          {items.map((item) => (
            <button
              key={item.label}
              data-permission={permissionFor(item.label)}
              onClick={item.action}
              className="w-full text-left px-4 py-2 text-[13px] hover:bg-[#FFFFFF] transition-colors"
              style={{ color: item.red ? "#DC2626" : item.green ? "#059669" : "#1A1A2E" }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────

type PageMode = "factures" | "avoirs" | "devis";

function normalizePageMode(mode?: string | null): PageMode {
  return mode === "devis" ? "devis" : "factures";
}

export default function InvoicesPage({ dossierId: propDossierId, initialMode, facturesTitle = "Factures" }: { dossierId?: string; initialMode?: PageMode; facturesTitle?: string } = {}) {
  const entitlements = usePlanEntitlements();
  const ownerId = useAccountOwnerId();
  const { period: globalPeriod } = useGlobalPeriod();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requestedSearch = searchParams.get("q") ?? "";
  const dossierId = propDossierId ?? searchParams.get("dossier_id");
  const basePath = dossierId ? `/comptable-pro/dossiers/${dossierId}/factures` : "/factures";
  const newInvoiceOpen = searchParams.get("newInvoice") === "1";
  const newInvoiceParams = new URLSearchParams(searchParams);
  newInvoiceParams.set("newInvoice", "1");
  const [invoices, setInvoices] = useState<InvoiceExt[]>([]);
  const [mode, setMode] = useWorkspaceState<PageMode>("invoices.mode", normalizePageMode(searchParams.get("mode") ?? initialMode));
  const [savedTab, setSavedTab] = useWorkspaceState<TabKey>("invoices.tab", "all");
  const requestedPaidTab = searchParams.get("statut") === "paid";
  const tab = mode === "factures" && requestedPaidTab ? "paid" : savedTab;
  const [searchState, setSearchState] = useWorkspaceState("invoices.searchState", { source: requestedSearch, value: requestedSearch });
  const search = searchState.source === requestedSearch ? searchState.value : requestedSearch;
  const setSearch = (value: string) => setSearchState({ source: requestedSearch, value });
  const [dateFrom, setDateFrom] = useWorkspaceState("invoices.dateFrom", "");
  const [dateTo, setDateTo] = useWorkspaceState("invoices.dateTo", "");
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [sortKey, setSortKey] = useWorkspaceState<InvoiceSortKey>("invoices.sortKey", "date");
  const [sortDirection, setSortDirection] = useWorkspaceState<SortDirection>("invoices.sortDirection", "desc");
  const [selectedIds, setSelectedIds] = useWorkspaceState<Set<string>>("invoices.selectedIds", new Set());
  const [selectionMode, setSelectionMode] = useState(() => selectedIds.size > 0);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [bulkImportType, setBulkImportType] = useState<"facture" | "avoir_client">("facture");
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  const supabase = createClient();

  function setTab(nextTab: TabKey) {
    setSavedTab(nextTab);
    if (requestedPaidTab) {
      const url = new URL(window.location.href);
      url.searchParams.delete("statut");
      window.history.replaceState(null, "", url);
    }
  }

  useEffect(() => {
    if (!actionsOpen) return;
    function closeMenus(event: MouseEvent) {
      const target = event.target as Node;
      if (!actionsRef.current?.contains(target)) setActionsOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setActionsOpen(false);
      }
    }
    document.addEventListener("mousedown", closeMenus);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeMenus);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [actionsOpen]);

  const [appliedPeriod, setAppliedPeriod] = useWorkspaceState("invoices.appliedPeriod", "");
  useEffect(() => {
    const periodKey = `${globalPeriod.start}:${globalPeriod.end}`;
    if (appliedPeriod === periodKey) return;
    setDateFrom(globalPeriod.start);
    setDateTo(globalPeriod.end);
    setAppliedPeriod(periodKey);
  }, [globalPeriod.start, globalPeriod.end, appliedPeriod, setAppliedPeriod, setDateFrom, setDateTo]);

  async function load() {
    setLoadFailed(false);
    if (!ownerId) {
      setInvoices([]);
      setLoading(false);
      return;
    }
    function fetchInvoices(includeBillingEmail: boolean) {
      const query = supabase.from("invoices").select(includeBillingEmail
        ? "*, clients(id, name, email, phone, billing_email)"
        : "*, clients(id, name, email, phone)");
      return (dossierId
        ? query.eq("dossier_id", dossierId)
        : query.eq("user_id", ownerId).is("dossier_id", null))
        .order("created_at", { ascending: false });
    }

    try {
      let result = await fetchInvoices(true);
      if (isMissingDatabaseColumn(result.error, "clients", "billing_email")) {
        result = await fetchInvoices(false);
      }
      if (result.error) throw result.error;
      setInvoices((result.data ?? []) as InvoiceExt[]);
    } catch (error) {
      console.error("[factures] Invoice list unavailable", error);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }

  async function acceptDevis(id: string) {
    const { error } = await supabase.from("invoices").update({
      devis_status: "accepté",
      devis_accepted_at: new Date().toISOString(),
    }).eq("id", id);
    if (error) { toast.error("Erreur lors de la mise à jour"); return; }
    setInvoices(prev => prev.map(i => i.id === id ? { ...i, devis_status: "accepté" } as any : i));
    toast.success("Devis marqué comme accepté");
  }

  async function refuseDevis(id: string) {
    const reason = prompt("Motif du refus (optionnel) :");
    const { error } = await supabase.from("invoices").update({
      devis_status: "refusé",
      devis_refused_at: new Date().toISOString(),
      ...(reason ? { devis_refused_reason: reason } : {}),
    }).eq("id", id);
    if (error) { toast.error("Erreur lors de la mise à jour"); return; }
    setInvoices(prev => prev.map(i => i.id === id ? { ...i, devis_status: "refusé" } as any : i));
    toast.success("Devis marqué comme refusé");
  }

  async function convertDevis(id: string) {
    if (!confirm("Convertir ce devis en facture ? Une nouvelle facture sera créée.")) return;
    try {
      const res = await fetch(`/api/devis/${id}/convert`, { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(json.error || "Erreur lors de la conversion"); return; }
      toast.success(`Facture ${json.invoice_number} créée`);
      load();
    } catch { toast.error("Erreur lors de la conversion"); }
  }

  useEffect(() => { load(); }, []);
  const [appliedMode, setAppliedMode] = useWorkspaceState("invoices.appliedMode", "");
  useEffect(() => {
    const requestedMode = searchParams.get("mode");
    const nextMode = normalizePageMode(requestedMode ?? initialMode);
    if (appliedMode === nextMode) return;
    setMode(nextMode);
    setAppliedMode(nextMode);
  }, [initialMode, searchParams, appliedMode, setAppliedMode, setMode]);
  async function deleteInvoice(id: string) {
    const invoice = invoices.find((item) => item.id === id);
    const isAvoir = (invoice as any)?.invoice_type === "avoir_client";
    if (!invoice || !canPermanentlyDeleteInvoice(invoice.status, (invoice as any).invoice_type)) {
      toast.error(isAvoir
        ? "Un avoir émis ne peut pas être supprimé."
        : "Une facture finalisée ne peut pas être supprimée. Créez un avoir pour la corriger.");
      return;
    }
    if (!confirm(`Supprimer ${isAvoir ? "cet avoir" : "cette facture"} ?`)) return;
    const { error } = await supabase.from("invoices").delete().eq("id", id);
    if (error) { toast.error("Erreur lors de la suppression"); return; }
    setInvoices((prev) => prev.filter((i) => i.id !== id));
    toast.success(isAvoir ? "Avoir supprimé" : "Facture supprimée");
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const billingDocuments = invoices.filter(
    (i) => (i as any).invoice_type !== "devis"
  );
  const devis = invoices.filter(
    (i) => (i as any).invoice_type === "devis"
  );

  const modeInvoices = mode === "devis" ? devis : billingDocuments;

  const activeTabs = mode === "devis" ? DEVIS_TABS : TABS;

  const tabCounts = activeTabs.reduce((acc, t) => {
    acc[t.key] = t.key === "all"
      ? modeInvoices.length
      : mode === "devis"
        ? modeInvoices.filter((i) => (i as any).devis_status === t.key).length
        : modeInvoices.filter((i) => i.status === t.key || (t.key === "sent" && i.status === "partiellement_payee")).length;
    return acc;
  }, {} as Record<TabKey, number>);

  const filtered = modeInvoices
    .filter((i) => {
      if (tab === "all") return true;
      if (mode === "devis") return (i as any).devis_status === tab;
      return i.status === tab || (tab === "sent" && i.status === "partiellement_payee");
    })
    .filter((i) => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (
        i.invoice_number.toLowerCase().includes(q) ||
        ((i as any).clients?.name ?? "").toLowerCase().includes(q) ||
        (mode === "devis" && ((i as any).devis_objet ?? "").toLowerCase().includes(q)) ||
        (mode === "factures" && ((i as any).avoir_reason ?? "").toLowerCase().includes(q))
      );
    })
    .filter((i) => {
      if (dateFrom && i.issue_date < dateFrom) return false;
      if (dateTo && i.issue_date > dateTo) return false;
      return true;
    });

  function handleSort(nextKey: InvoiceSortKey) {
    const next = nextSort(sortKey, sortDirection, nextKey);
    setSortKey(next.key);
    setSortDirection(next.direction);
  }

  const sorted = useMemo(() => {
    const valueFor = (invoice: InvoiceExt, key: InvoiceSortKey): string | number | null => {
      switch (key) {
        case "number": return invoice.invoice_number;
        case "client": return (invoice as any).clients?.name ?? "";
        case "object": return mode === "devis" ? ((invoice as any).devis_objet ?? "") : ((invoice as any).avoir_reason ?? "");
        case "subtotal": return Number(invoice.subtotal ?? 0);
        case "tva": return Number(invoice.tax_amount ?? 0);
        case "total": return Number(invoice.total ?? 0);
        case "date": return invoice.issue_date;
        case "due": return mode === "devis" ? ((invoice as any).devis_expiry_date ?? "") : (invoice.due_date ?? "");
        case "status": return mode === "devis" ? ((invoice as any).devis_status ?? "") : (invoice.status ?? "");
        default: return "";
      }
    };
    return [...filtered].sort((a, b) => compareValues(valueFor(a, sortKey), valueFor(b, sortKey), sortDirection));
  }, [filtered, sortKey, sortDirection, mode]);

  const visibleIds = sorted.map((invoice) => invoice.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const someVisibleSelected = visibleIds.some((id) => selectedIds.has(id));
  const selectedInvoices = modeInvoices.filter((invoice) => selectedIds.has(invoice.id));
  const selectedInvoiceIds = selectedInvoices.map((invoice) => invoice.id);

  function toggleAllVisible() {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allVisibleSelected) visibleIds.forEach((id) => next.delete(id));
      else visibleIds.forEach((id) => next.add(id));
      return next;
    });
  }

  async function bulkSetStatus() {
    if (!selectedInvoices.length) return;
    const plural = selectedInvoices.length > 1;
    if (!confirm(
      `Confirmer l’émission de ${selectedInvoices.length} document${plural ? "s" : ""} sélectionné${plural ? "s" : ""} ?`
    )) return;
    setBulkBusy(true);

    let failed: unknown = null;
    if (mode === "factures") {
      const nonDraft = selectedInvoices.find((invoice) => invoice.status !== "draft");
      if (nonDraft) {
        setBulkBusy(false);
        toast.error("Seuls les brouillons peuvent être finalisés en attente.");
        return;
      }
      try {
        await Promise.all(selectedInvoices.map((invoice) =>
          (invoice as any).invoice_type === "avoir_client"
            ? finalizeDraftCreditNote(invoice.id, dossierId)
            : finalizeDraftInvoice(invoice.id, dossierId)
        ));
      } catch (error) {
        failed = error;
      }
    }

    setBulkBusy(false);
    if (failed) {
      toast.error(translateError(failed));
      await load();
      return;
    }
    setInvoices((current) => current.map((invoice) => {
      if (!selectedIds.has(invoice.id)) return invoice;
      return { ...invoice, status: "sent" as InvoiceStatus };
    }));
    setSelectedIds(new Set());
    toast.success(`${selectedInvoices.length} élément${selectedInvoices.length > 1 ? "s" : ""} mis à jour`);
  }

  async function bulkSetDevisStatus(status: "accepté" | "refusé") {
    if (!selectedInvoices.length) return;
    const action = status === "accepté" ? "accepter" : "refuser";
    if (!confirm(
      `Confirmer : ${action} ${selectedInvoices.length} devis sélectionné${selectedInvoices.length > 1 ? "s" : ""} ?`
    )) return;
    setBulkBusy(true);
    const timestampField = status === "accepté" ? "devis_accepted_at" : "devis_refused_at";
    const { error } = await supabase.from("invoices").update({
      devis_status: status,
      [timestampField]: new Date().toISOString(),
    }).in("id", selectedInvoiceIds);
    setBulkBusy(false);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    setInvoices((current) => current.map((invoice) =>
      selectedIds.has(invoice.id) ? { ...invoice, devis_status: status } as InvoiceExt : invoice
    ));
    setSelectedIds(new Set());
    toast.success(`${selectedInvoices.length} devis mis à jour`);
  }

  async function bulkDelete() {
    if (!selectedInvoices.length) return;
    const protectedInvoice = selectedInvoices.find((invoice) =>
      !canPermanentlyDeleteInvoice(invoice.status, (invoice as any).invoice_type));
    if (protectedInvoice) {
      toast.error("La sélection contient une facture finalisée. Utilisez un avoir pour la corriger.");
      return;
    }
    const label = mode === "factures" ? "document" : "devis";
    if (!confirm(`Supprimer ${selectedInvoices.length} ${label}${selectedInvoices.length > 1 ? "s" : ""} sélectionné${selectedInvoices.length > 1 ? "s" : ""} ?`)) return;
    setBulkBusy(true);
    const { error } = await supabase.from("invoices").delete().in("id", selectedInvoiceIds);
    setBulkBusy(false);
    if (error) {
      toast.error(translateError(error));
      return;
    }
    setInvoices((current) => current.filter((invoice) => !selectedInvoiceIds.includes(invoice.id)));
    setSelectedIds(new Set());
    toast.success(`${selectedInvoices.length} élément${selectedInvoices.length > 1 ? "s" : ""} supprimé${selectedInvoices.length > 1 ? "s" : ""}`);
  }

  const hasFilters = Boolean(search || dateFrom || dateTo || tab !== "all");

  function closeNewInvoice() {
    const url = new URL(window.location.href);
    if (url.pathname !== pathname || !url.searchParams.has("newInvoice")) return;
    url.searchParams.delete("newInvoice");
    url.searchParams.delete("client_id");
    window.history.replaceState(null, "", url);
  }

  return (
    <div>
      {ownerId && (
        <NewInvoiceDrawer
          open={newInvoiceOpen}
          userId={ownerId}
          dossierId={dossierId ?? undefined}
          clientId={searchParams.get("client_id")}
          backHref={basePath}
          onClose={closeNewInvoice}
          onSaved={load}
        />
      )}
      <BulkInvoiceImportModal
        key={bulkImportType}
        open={bulkImportOpen}
        dossierId={dossierId}
        documentType={bulkImportType}
        onClose={() => setBulkImportOpen(false)}
        onImported={load}
      />
      {/* ─── Page header ──────────────────────────────────────────────────── */}
      <div className="mb-5 flex flex-col items-stretch justify-between gap-4 xl:flex-row xl:items-center">
        <div className="flex items-center gap-2.5">
          <div className="page-title-icon flex h-9 w-9 flex-shrink-0 items-center justify-center">
            {mode === "devis"
                ? <NAVIGATION_ICONS.quotes size={18} />
                : <NAVIGATION_ICONS.invoices size={18} />}
          </div>
          <div>
            <h1 className="text-[18px] font-medium text-[#1A1A2E] leading-none">
              {mode === "devis" ? "Devis" : facturesTitle}
            </h1>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5">
              {mode === "devis" ? "Propositions commerciales envoyées aux clients" : "Gérez et suivez vos factures et avoirs clients"}
            </p>
          </div>
        </div>
        {mode === "devis" ? (
          <Link data-permission="invoice:create" href="/devis/nouveau"
            className="ui-control inline-flex h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg border px-3.5 text-[12px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold sm:h-9 sm:w-auto border-[#111621] bg-[#111621] text-white hover:border-[#25334B] hover:bg-[#25334B]">
            <Plus size={15} strokeWidth={1.75} aria-hidden="true" /> Nouveau Devis
          </Link>
        ) : (
          <div className="flex flex-wrap items-center gap-2 xl:shrink-0">
            <Link data-permission="invoice:create" href={ownerId ? `${basePath}?${newInvoiceParams}` : `${basePath}/nouvelle`} scroll={false} aria-haspopup="dialog" className="ui-control workspace-action-filled inline-flex items-center justify-center whitespace-nowrap rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-workspace-accent">
              <Plus size={13} strokeWidth={1.75} aria-hidden="true" /> Nouvelle facture
            </Link>
            <div ref={actionsRef} className="relative">
              <button
                type="button"
                onClick={() => setActionsOpen((open) => !open)}
                aria-label="Plus d’actions sur les factures et avoirs"
                aria-expanded={actionsOpen}
                aria-haspopup="menu"
                className="ui-control workspace-action-icon flex items-center justify-center rounded-lg border border-[#D7DADF] bg-white text-[#374151] transition-colors hover:border-[#B8BEC8] hover:bg-[#F8F9FB]"
              >
                <MoreHorizontal size={13} aria-hidden="true" />
              </button>
              {actionsOpen && (
                <div role="menu" className="absolute right-0 top-[calc(100%+6px)] z-50 min-w-[230px] rounded-lg border border-black/10 bg-white p-1.5 shadow-[0_12px_30px_rgba(13,21,38,0.14)]">
                  {entitlements.features.avoirs && (
                    <Link
                      data-permission="invoice:create"
                      role="menuitem"
                      href={`${basePath}/avoirs/nouveau`}
                      onClick={() => setActionsOpen(false)}
                      className="flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-[12px] font-medium text-[#374151] transition-colors hover:bg-[#F4F3ED] hover:text-[#111621]"
                    >
                      <Plus size={15} strokeWidth={1.75} aria-hidden="true" /> Nouvel avoir
                    </Link>
                  )}
                  <button
                    data-permission="invoice:create"
                    role="menuitem"
                    type="button"
                    onClick={() => { setActionsOpen(false); setBulkImportType("facture"); setBulkImportOpen(true); }}
                    className="flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-[12px] font-medium text-[#374151] transition-colors hover:bg-[#F4F3ED] hover:text-[#111621]"
                  >
                    <Upload size={15} aria-hidden="true" /> Importer des factures
                  </button>
                  {entitlements.features.avoirs && (
                    <button
                      data-permission="invoice:create"
                      role="menuitem"
                      type="button"
                      onClick={() => { setActionsOpen(false); setBulkImportType("avoir_client"); setBulkImportOpen(true); }}
                      className="flex w-full items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-[12px] font-medium text-[#374151] transition-colors hover:bg-[#F4F3ED] hover:text-[#111621]"
                    >
                      <Upload size={15} aria-hidden="true" /> Importer des avoirs client
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <HStack as="section" aria-label="Filtres des documents" vAlign="center" wrap="wrap" gap={2} padding={2}
        className="mb-4 rounded-xl border border-astryx-border bg-settings-sidebar">
        <HStack role="group" aria-label="Filtrer par statut" vAlign="center" gap={0.5} wrap="wrap"
          className="max-w-full shrink-0">
          {activeTabs.map(({ key, label }) => {
            const isActive = tab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => { setTab(key); setSelectedIds(new Set()); }}
                aria-pressed={isActive}
                className="inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-transparent px-2 text-xs font-medium text-astryx-secondary transition-colors hover:bg-astryx-hover hover:text-astryx-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-workspace-accent aria-pressed:border-astryx-border aria-pressed:bg-astryx-surface aria-pressed:text-astryx-text"
              >
                {label}
                {key !== "all" && tabCounts[key] > 0 && (
                  <Text type="supporting" color="secondary" hasTabularNumbers>{tabCounts[key]}</Text>
                )}
              </button>
            );
          })}
        </HStack>

        <TextInput
          type="search"
          size="sm"
          htmlName="invoice-search"
          autoComplete="off"
          label="Rechercher par client ou numéro de document"
          isLabelHidden
          value={search}
          onChange={setSearch}
          onKeyDown={event => { if (event.key === "Escape") setSearch(""); }}
          placeholder="Client ou n° de document…"
          enterKeyHint="search"
          startIcon="search"
          hasClear
          containerClassName="min-w-32 flex-1 sm:min-w-48"
          controlClassName="!border-0 !bg-gray-100 focus-within:outline focus-within:outline-2 focus-within:outline-workspace-accent [html[data-theme=dark]_&]:!bg-[--color-background-card]"
        />

        <HStack vAlign="center" gap={1} className="shrink-0">
          <Popover
            label="Filtrer par période"
            closeButtonLabel="Fermer le filtre de période"
            alignment="end"
            presentation="adaptive"
            content={(
              <VStack gap={3}>
                <VStack as="label" gap={1}>
                  <Text type="label">Date de début</Text>
                  <input type="date" name="invoice-date-from" value={dateFrom}
                    onChange={event => setDateFrom(event.target.value)}
                    className="w-full rounded-md border border-astryx-border bg-astryx-surface px-2 py-1.5 text-sm text-astryx-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-workspace-accent" />
                </VStack>
                <VStack as="label" gap={1}>
                  <Text type="label">Date de fin</Text>
                  <input type="date" name="invoice-date-to" value={dateTo}
                    onChange={event => setDateTo(event.target.value)}
                    className="w-full rounded-md border border-astryx-border bg-astryx-surface px-2 py-1.5 text-sm text-astryx-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-workspace-accent" />
                </VStack>
              </VStack>
            )}
          >
            <Button
              type="button"
              label={dateFrom || dateTo ? "Période filtrée" : "Filtrer par période"}
              variant="ghost"
              size="sm"
              isIconOnly
              icon={<Icon icon="calendar" color={dateFrom || dateTo ? "accent" : "inherit"} />}
            />
          </Popover>
          <Button
            type="button"
            label="Sélectionner"
            tooltip="Sélectionner"
            variant="ghost"
            size="sm"
            isIconOnly
            aria-pressed={selectionMode}
            icon={<Icon icon={selectionMode ? SquareCheck : Square} />}
            onClick={() => { if (selectionMode) setSelectedIds(new Set()); setSelectionMode(!selectionMode); setActionsOpen(false); }}
          />
          {hasFilters && (
            <Button
              type="button"
              label="Réinitialiser"
              tooltip="Réinitialiser les filtres"
              variant="ghost"
              size="sm"
              isIconOnly
              icon={<Icon icon="close" />}
              onClick={() => { setSearch(""); setTab("all"); setDateFrom(""); setDateTo(""); setSelectedIds(new Set()); }}
            />
          )}
        </HStack>
      </HStack>

      <TableBulkActions
        tone="neutral"
        count={selectedInvoices.length}
        noun={mode === "factures" ? "document" : "devis"}
        busy={bulkBusy}
        onClear={() => setSelectedIds(new Set())}
      >
        {mode === "factures" && (
          <>
            <button
              data-permission="invoice:create"
              type="button"
              disabled={bulkBusy}
              onClick={bulkSetStatus}
              className="btn btn-sm border-[#D7DADF] bg-white text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-50"
            >
              <Send size={13} /> Émettre / envoyer
            </button>
          </>
        )}
        {mode === "devis" && (
          <>
            <button
              data-permission="invoice:create"
              type="button"
              disabled={bulkBusy}
              onClick={() => bulkSetDevisStatus("accepté")}
              className="btn btn-sm border-[#A7D7C5] bg-white text-[#047857] disabled:opacity-50"
            >
              <CheckCircle2 size={13} /> Accepter
            </button>
            <button
              data-permission="invoice:create"
              type="button"
              disabled={bulkBusy}
              onClick={() => bulkSetDevisStatus("refusé")}
              className="btn btn-sm border-[#FECACA] bg-white text-[#B91C1C] disabled:opacity-50"
            >
              <ThumbsDown size={13} /> Refuser
            </button>
          </>
        )}
        <button
          data-permission="invoice:delete"
          type="button"
          disabled={bulkBusy}
          onClick={bulkDelete}
          className="btn btn-sm border-[#D7DADF] bg-white text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-50"
        >
          {bulkBusy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
          Supprimer
        </button>
      </TableBulkActions>

      {/* ─── Table ────────────────────────────────────────────────────────── */}
      <div className="tbl">
        <table>
          <thead>
            <tr>
              {selectionMode && (
                <th className="table-selection-cell">
                  <TableSelectionCheckbox tone="neutral"
                    checked={allVisibleSelected}
                    indeterminate={someVisibleSelected && !allVisibleSelected}
                    onChange={toggleAllVisible}
                    label="Sélectionner les lignes affichées"
                  />
                </th>
              )}
              <SortableTh sortKey="number" label={mode === "devis" ? "N° Devis" : "N° Facture / Avoir"} activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableTh sortKey="client" label="Client" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              {mode === "devis"
                ? <SortableTh sortKey="object" label="Objet" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
                : <>
                  <SortableTh sortKey="subtotal" label="HT" align="left" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
                  <SortableTh sortKey="tva" label="TVA" align="left" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
                </>}
              <SortableTh sortKey={mode === "devis" ? "subtotal" : "total"} label={mode === "devis" ? "Total HT" : "TTC / Paiement"} align="left" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              {mode === "devis" && <SortableTh sortKey="total" label="TTC" align="left" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />}
              <SortableTh sortKey="date" label="Date" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableTh sortKey="due" label={mode === "devis" ? "Expiration" : "Échéance"} activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <SortableTh sortKey="status" label="Statut" activeKey={sortKey} direction={sortDirection} onSort={handleSort} />
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={selectionMode ? 10 : 9} className="loading-cell">
                  Chargement...
                </td>
              </tr>
            )}
            {!loading && loadFailed && (
              <tr>
                <td colSpan={selectionMode ? 10 : 9} className="empty-cell">
                  <p role="alert">Impossible de charger les documents.</p>
                  <Button label="Réessayer" size="sm" onClick={() => {
                    setLoading(true);
                    void load();
                  }} />
                </td>
              </tr>
            )}
            {!loading && !loadFailed && filtered.length === 0 && (
              <tr>
                <td colSpan={selectionMode ? 10 : 9} className="empty-cell">
                  <p className="text-[#6B7280] text-[12.5px]">
                    {mode === "devis"
                        ? "Aucun devis. Créez votre première proposition commerciale."
                        : "Aucune facture ou avoir. Créez votre premier document et envoyez-le à votre client."}
                  </p>
                </td>
              </tr>
            )}
            {sorted.map((inv) => {
              const totalTtc = Number(inv.total);

              if (mode === "devis") {
                const ds = (inv as any).devis_status as string ?? "brouillon";
                const expiryDate = (inv as any).devis_expiry_date as string | null;
                const today = new Date().toISOString().slice(0, 10);
                const isExpired = expiryDate && expiryDate < today && ds !== "accepté" && ds !== "refusé";
                return (
                  <tr key={inv.id} className={selectedIds.has(inv.id) ? "bg-[#F3F4F6]" : undefined}>
                    {selectionMode && (
                      <td className="table-selection-cell">
                        <TableSelectionCheckbox tone="neutral"
                          checked={selectedIds.has(inv.id)}
                          onChange={() => toggleSelected(inv.id)}
                          label={`Sélectionner ${inv.invoice_number}`}
                        />
                      </td>
                    )}
                    <td>
                      <span className="font-medium text-[#525866]">{inv.invoice_number}</span>
                      <OpenWorkspaceTab href={`${basePath}/${inv.id}`} title={`Devis ${inv.invoice_number}`} />
                    </td>
                    <td>{(inv as any).clients?.name ?? "—"}</td>
                    <td className="text-[#525866] text-[11.5px] max-w-[120px] truncate">
                      {(inv as any).devis_objet ?? "—"}
                    </td>
                    <td className="whitespace-nowrap text-left text-[#525866]">{fmt(Number(inv.subtotal))}</td>
                    <td className="whitespace-nowrap text-left">{fmt(totalTtc)}</td>
                    <td className="text-[#525866]">{fmtDate(inv.issue_date)}</td>
                    <td className={isExpired ? "text-[#DC2626]" : "text-[#525866]"}>
                      {expiryDate ? fmtDate(expiryDate) : "—"}
                    </td>
                    <td>
                      <DocumentStatusBadge status={ds} />
                    </td>
                    <td>
                      <DevisMenu
                        inv={inv}
                        onDelete={deleteInvoice}
                        onAccept={acceptDevis}
                        onRefuse={refuseDevis}
                        onConvert={convertDevis}
                      />
                    </td>
                  </tr>
                );
              }

              const isAvoir = (inv as any).invoice_type === "avoir_client";
              const status = inv.status as string;
              const vatBreakdown = invoiceVatBreakdown(inv)
                .map((line) => `TVA ${line.rate}% ${isAvoir ? "- " : ""}${fmt(line.tax)}`)
                .join(" · ");

              return (
                <tr key={inv.id} className={selectedIds.has(inv.id) ? "bg-[#F3F4F6]" : undefined}>
                  {selectionMode && (
                    <td className="table-selection-cell">
                      <TableSelectionCheckbox tone="neutral"
                        checked={selectedIds.has(inv.id)}
                        onChange={() => toggleSelected(inv.id)}
                        label={`Sélectionner ${inv.invoice_number}`}
                      />
                    </td>
                  )}
                  <td>
                    <Link href={`${basePath}/${inv.id}`}
                      className="font-medium text-[#525866] transition-colors hover:text-gold">
                      {inv.invoice_number}
                    </Link>
                    {isAvoir && <span className="ml-2 rounded bg-[#F1F2F4] px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-[#6B7280]">Avoir</span>}
                    <OpenWorkspaceTab href={`${basePath}/${inv.id}`} title={`${isAvoir ? "Avoir" : "Facture"} ${inv.invoice_number}`} />
                  </td>
                  <td>{(inv as any).clients?.name ?? "—"}</td>
                  <td className="whitespace-nowrap text-left text-[#525866]">
                    {isAvoir ? "- " : ""}{fmt(Number(inv.subtotal))}
                  </td>
                  <td className="whitespace-nowrap text-left text-[#525866]" title={vatBreakdown || undefined}>
                    {isAvoir ? "- " : ""}{fmt(Number(inv.tax_amount))}
                  </td>
                  <td className="text-left">
                    {isAvoir ? (
                      <span className="text-[#525866]">- {fmt(totalTtc)}</span>
                    ) : (
                      <span>{fmt(totalTtc)}</span>
                    )}
                  </td>
                  <td className="text-[#525866]">{fmtDate(inv.issue_date)}</td>
                  <td className={status === "overdue" ? "text-[#DC2626]" : "text-[#525866]"} title={isAvoir ? ((inv as any).avoir_reason ?? undefined) : undefined}>
                    {isAvoir ? "—" : inv.due_date ? fmtDate(inv.due_date) : "—"}
                  </td>
                  <td>
                    <DocumentStatusBadge status={status} documentType={inv.invoice_type} />
                  </td>
                  <td>
                    <InvoiceMenu
                      inv={inv}
                      onDelete={deleteInvoice}
                      basePath={basePath}
                      isAvoir={isAvoir}
                      canCreateAvoir={entitlements.features.avoirs}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
