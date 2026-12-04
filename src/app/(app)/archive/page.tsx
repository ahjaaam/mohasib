"use client";

import { useState, useEffect, useCallback } from "react";
import ArchiveExplorer from "@/components/ArchiveExplorer";
import ArchiveFileIcon from "@/components/ArchiveFileIcon";
import { createClient } from "@/lib/supabase/client";
import toast from "react-hot-toast";
import { FolderOpen, Download, X, Plus, Loader2, FileArchive, FileText, Inbox, UploadCloud, Share2, Trash2 } from "lucide-react";
import { useAccountOwnerId } from "@/hooks/useAccountOwner";
import { translateError } from "@/lib/errors";
import GoogleDriveIcon from "@/components/GoogleDriveIcon";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";

// ─── Types ────────────────────────────────────────────────────────────────────

type DocType = "invoice" | "recu" | "company_document";

interface ArchiveDoc {
  id: string;
  name: string;
  type: DocType;
  date: string;
  addedAt?: string;
  url: string | null;
  mime_type?: string | null;
  file_name?: string | null;
  amount?: number;
  subtitle: string;
  client?: string;
  // receipt
  vendor?: string;
  storage_path?: string | null;
  // company doc
  document_category?: string;
  expiration_date?: string | null;
  notes?: string | null;
  archive_id?: string | null;
  storage_provider?: "supabase" | "google_drive";
}

// ─── Constants ────────────────────────────────────────────────────────────────

function sourceMeta(doc: ArchiveDoc) {
  if (doc.type === "invoice") {
    return { label: "Facturation", color: "var(--gold)", bg: "#FAF3EA", Icon: FileText };
  }
  if (doc.type === "recu") {
    return { label: "Achats", color: "var(--gold)", bg: "#FAF3EA", Icon: Inbox };
  }
  if (doc.storage_provider === "google_drive" || doc.archive_id) {
    return { label: "Google Drive", color: "var(--gold)", bg: "#FAF3EA", Icon: GoogleDriveIcon };
  }
  return { label: "Ajout manuel", color: "var(--gold)", bg: "#FAF3EA", Icon: UploadCloud };
}

const DOC_CATEGORIES = [
  "Certificat ICE", "RC", "Patente", "Statuts",
  "Contrat", "Attestation", "Relevé bancaire", "Autre",
];

function fmtAmt(n: number) { return n.toLocaleString("fr-MA") + " MAD"; }

const PREVIEW_CACHE_LIMIT = 4;
const previewCache = new Map<string, string>();
const pendingPreviews = new Map<string, Promise<string>>();

function isPreviewable(doc: ArchiveDoc) {
  return !!doc.url && (
    doc.mime_type?.includes("pdf") ||
    doc.mime_type?.startsWith("image/") ||
    doc.url.includes(".pdf") ||
    /\.(jpe?g|png|webp)$/i.test(doc.url)
  );
}

function cachedPreview(url: string, refresh = false) {
  const objectUrl = previewCache.get(url);
  if (!objectUrl) return null;
  if (refresh) {
    previewCache.delete(url);
    previewCache.set(url, objectUrl);
  }
  return objectUrl;
}

function loadPreview(url: string) {
  const cached = cachedPreview(url, true);
  if (cached) return Promise.resolve(cached);

  const pending = pendingPreviews.get(url);
  if (pending) return pending;

  const request = fetch(url, { credentials: "include" })
    .then(async (response) => {
      if (!response.ok) throw new Error("Aperçu indisponible");
      const objectUrl = URL.createObjectURL(await response.blob());
      previewCache.set(url, objectUrl);
      while (previewCache.size > PREVIEW_CACHE_LIMIT) {
        const oldest = previewCache.entries().next().value as [string, string] | undefined;
        if (!oldest) break;
        previewCache.delete(oldest[0]);
        URL.revokeObjectURL(oldest[1]);
      }
      return objectUrl;
    })
    .finally(() => pendingPreviews.delete(url));

  pendingPreviews.set(url, request);
  return request;
}

function prefetchPreview(doc: ArchiveDoc) {
  if (isPreviewable(doc) && doc.url) void loadPreview(doc.url).catch(() => undefined);
}

// ─── Preview panel ────────────────────────────────────────────────────────────

function PreviewPanel({ doc, onClose, onDelete }: {
  doc: ArchiveDoc;
  onClose: () => void;
  onDelete: (doc: ArchiveDoc) => void;
}) {
  const { label } = sourceMeta(doc);
  const isPdf = doc.mime_type?.includes("pdf") || doc.url?.includes(".pdf");
  const isImg = doc.mime_type?.startsWith("image/") || /\.(jpe?g|png|webp)$/i.test(doc.url ?? "");
  const previewable = isPdf || isImg;
  const initialPreviewUrl = doc.url ? cachedPreview(doc.url) : null;
  const [preview, setPreview] = useState<{
    url: string | null;
    status: "loading" | "ready" | "error";
  }>(() => ({
    url: initialPreviewUrl,
    status: previewable && !initialPreviewUrl ? "loading" : "ready",
  }));

  useEffect(() => {
    if (!doc.url || !previewable || initialPreviewUrl) return;
    let active = true;
    loadPreview(doc.url)
      .then((url) => {
        if (active) setPreview({ url, status: "ready" });
      })
      .catch(() => {
        // Some storage providers cannot be fetched by browser JavaScript even
        // though the browser can still display their URL in an iframe/image.
        if (active) setPreview({ url: doc.url, status: "ready" });
      });
    return () => { active = false; };
  }, [doc.url, initialPreviewUrl, previewable]);

  async function shareDoc() {
    if (!doc.url) return;

    const url = new URL(doc.url, window.location.origin).href;
    if (navigator.share) {
      try {
        await navigator.share({ title: doc.name, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      toast.success("Lien du document copié");
    } catch {
      toast.error("Impossible de partager ce document");
    }
  }

  return (
    <div className="flex flex-col h-full bg-[#FFFFFF]">
      {/* Document toolbar */}
      <div className="flex flex-shrink-0 items-center justify-between gap-3 border-b border-black/[0.08] bg-white px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center">
            <ArchiveFileIcon doc={doc} size={30} />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[12.5px] font-semibold text-[#1A1A2E]">{doc.name}</p>
            <p className="truncate text-[10.5px] text-[#8B929D]">{label}</p>
          </div>
        </div>

        <div className="flex flex-shrink-0 items-center gap-1.5">
          {doc.url ? (
            <a
              href={doc.url}
              download
              aria-label="Télécharger le document"
              className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-black/[0.10] bg-white px-2.5 text-[11px] font-medium text-[#374151] transition-colors hover:bg-[#F3F4F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30"
              title="Télécharger le document"
            >
              <Download size={13} aria-hidden="true" />
              <span className="hidden lg:inline">Télécharger</span>
            </a>
          ) : (
            <button type="button" disabled aria-label="Téléchargement indisponible" className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-black/[0.08] px-2.5 text-[11px] font-medium text-[#9CA3AF] opacity-60" title="Téléchargement indisponible">
              <Download size={13} aria-hidden="true" />
              <span className="hidden lg:inline">Télécharger</span>
            </button>
          )}
          <button
            type="button"
            data-permission="document:delete"
            disabled={doc.type === "invoice"}
            aria-label={doc.type === "invoice" ? "Suppression disponible depuis Facturation" : "Supprimer le document"}
            onClick={() => onDelete(doc)}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-2.5 text-[11px] font-medium text-red-600 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/25 disabled:cursor-not-allowed disabled:border-black/[0.08] disabled:text-[#9CA3AF] disabled:opacity-60"
            title={doc.type === "invoice" ? "Supprimez cette facture depuis Facturation" : "Supprimer le document"}
          >
            <Trash2 size={13} aria-hidden="true" />
            <span className="hidden lg:inline">Supprimer</span>
          </button>
          <button
            type="button"
            disabled={!doc.url}
            aria-label={doc.url ? "Partager le document" : "Partage indisponible"}
            onClick={() => void shareDoc()}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-black/[0.10] bg-white px-2.5 text-[11px] font-medium text-[#374151] transition-colors hover:bg-[#F3F4F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30 disabled:cursor-not-allowed disabled:text-[#9CA3AF] disabled:opacity-60"
            title={doc.url ? "Partager le document" : "Partage indisponible"}
          >
            <Share2 size={13} aria-hidden="true" />
            <span className="hidden lg:inline">Partager</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le document"
            className="ml-0.5 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#6B7280] transition-colors hover:bg-[#F3F4F6] hover:text-[#1A1A2E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/30"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Preview area */}
      <div className="flex-1 bg-[#F3F4F6] flex items-center justify-center overflow-hidden relative">
        {preview.status === "loading" ? (
          <div className="flex flex-col items-center gap-2 text-[#6B7280]" role="status" aria-live="polite">
            <Loader2 size={24} className="animate-spin text-gold" />
            <p className="text-[12px]">Chargement de l’aperçu…</p>
          </div>
        ) : preview.status === "error" ? (
          <div className="text-center p-8">
            <FileArchive size={48} className="text-[#6B7280] mx-auto mb-3" />
            <p className="text-[13px] text-[#6B7280] mb-4">Impossible de charger l’aperçu</p>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                if (!doc.url) return;
                setPreview({ url: null, status: "loading" });
                loadPreview(doc.url)
                  .then((url) => setPreview({ url, status: "ready" }))
                  .catch(() => setPreview({ url: null, status: "error" }));
              }}
            >
              Réessayer
            </button>
          </div>
        ) : doc.url ? (
          isPdf ? (
            <iframe
              src={(preview.url ?? doc.url) + "#toolbar=0&navpanes=0"}
              className="w-full h-full border-0"
              title={doc.name}
            />
          ) : isImg ? (
            <img src={preview.url ?? doc.url} alt={doc.name} className="object-contain w-full h-full p-4" />
          ) : (
            <div className="text-center p-8">
              <FileArchive size={48} className="text-[#6B7280] mx-auto mb-3" />
              <p className="text-[13px] text-[#6B7280] mb-4">Aperçu non disponible pour ce format</p>
              <a href={doc.url} target="_blank" rel="noopener noreferrer" className="btn btn-gold">
                <Download size={13} /> Télécharger
              </a>
            </div>
          )
        ) : (
          <div className="text-center p-8">
            <FolderOpen size={48} className="text-[#6B7280]/40 mx-auto mb-3" />
            <p className="text-[13px] text-[#6B7280]">Aucun aperçu disponible</p>
          </div>
        )}
      </div>

    </div>
  );
}

// ─── Upload modal ─────────────────────────────────────────────────────────────

function UploadModal({ dossierId, onClose, onUploaded }: {
  dossierId?: string;
  onClose: () => void;
  onUploaded: (doc: ArchiveDoc) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState(DOC_CATEGORIES[0]);
  const [customName, setCustomName] = useState("");
  const [expiry, setExpiry] = useState("");
  const [notes, setNotes] = useState("");
  const [uploading, setUploading] = useState(false);

  async function handleUpload() {
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("category", category);
      form.set("customName", customName);
      form.set("expiry", expiry);
      form.set("notes", notes);
      if (dossierId) form.set("dossierId", dossierId);
      const response = await fetch("/api/archive/documents", { method: "POST", body: form });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || "Ajout du document impossible.");
      const inserted = json.document;

      toast.success("Document ajouté à l'archive");
      onUploaded({
        id: inserted.id,
        name: inserted.name,
        type: "company_document",
        date: inserted.created_at,
        url: inserted.content_url,
        mime_type: inserted.mime_type,
        document_category: inserted.document_category,
        expiration_date: inserted.expiration_date,
        notes: inserted.notes,
        subtitle: inserted.document_category ?? "",
        archive_id: inserted.archive_id,
        storage_provider: inserted.storage_provider,
      });
      onClose();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : translateError(err));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[rgba(0,0,0,0.08)]">
          <h2 className="text-[14px] font-semibold">Ajouter un document</h2>
          <button onClick={onClose}><X size={16} className="text-[#6B7280]" /></button>
        </div>

        <div className="p-5 space-y-4">
          {/* Drop zone */}
          <label className="block border-2 border-dashed border-[rgba(0,0,0,0.12)] rounded-xl p-5 text-center cursor-pointer hover:border-gold transition-colors">
            <input type="file" className="hidden" accept=".pdf,.jpg,.jpeg,.png,.docx"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            {file ? (
              <p className="text-[13px] font-medium text-[#1A1A2E]">{file.name}</p>
            ) : (
              <>
                <FolderOpen size={28} className="text-[#6B7280]/50 mx-auto mb-2" />
                <p className="text-[12.5px] text-[#6B7280]">Glissez votre document ici</p>
                <p className="text-[11px] text-[#6B7280]/60 mt-0.5">PDF, JPG, PNG, DOCX — max 20 MB</p>
              </>
            )}
          </label>

          {/* Category */}
          <div>
            <label className="block text-[11.5px] font-medium text-[#6B7280] mb-1.5">Type de document</label>
            <div className="flex flex-wrap gap-1.5">
              {DOC_CATEGORIES.map((c) => (
                <button key={c} onClick={() => setCategory(c)}
                  className={`text-[11.5px] px-2.5 py-1 rounded-full border transition-colors ${
                    category === c
                      ? "bg-[#0D1526] text-white border-[#0D1526]"
                      : "border-[rgba(0,0,0,0.12)] text-[#6B7280] hover:border-gold"
                  }`}>
                  {c}
                </button>
              ))}
            </div>
          </div>

          {category === "Autre" && (
            <input className="input" placeholder="Nom du document" value={customName}
              onChange={(e) => setCustomName(e.target.value)} />
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11.5px] font-medium text-[#6B7280] mb-1.5">Date d'expiration (optionnel)</label>
              <input type="date" className="input" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
            </div>
          </div>

          <div>
            <label className="block text-[11.5px] font-medium text-[#6B7280] mb-1.5">Notes (optionnel)</label>
            <textarea className="input resize-none h-16" placeholder="Notes..." value={notes}
              onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-4 border-t border-[rgba(0,0,0,0.08)]">
          <button onClick={onClose} className="btn btn-outline">Annuler</button>
          <button data-permission="document:create" onClick={handleUpload} disabled={!file || uploading} className="btn workspace-action-filled">
            {uploading ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
            Ajouter au coffre
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function ArchivePage({ dossierId }: { dossierId?: string } = {}) {
  const ownerId = useAccountOwnerId();
  const [docs, setDocs] = useState<ArchiveDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ArchiveDoc | null>(null);
  const [showUpload, setShowUpload] = useState(false);
  const supabase = createClient();

  useEffect(() => {
    if (!selected) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setSelected(null); };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [selected]);

  // ── Load ──────────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    setLoading(true);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const [invoiceRes, recRes, cdRes] = await Promise.all([
      (dossierId
        ? supabase.from("invoices").select("id,invoice_number,issue_date,created_at,total,currency,invoice_type,clients(name)").eq("dossier_id", dossierId)
        : supabase.from("invoices").select("id,invoice_number,issue_date,created_at,total,currency,invoice_type,clients(name)").eq("user_id", ownerId).is("dossier_id", null)
      ).or("invoice_type.is.null,invoice_type.eq.facture").order("issue_date", { ascending: false }),
      (dossierId
        ? supabase.from("receipts").select("*").eq("user_id", ownerId).eq("dossier_id", dossierId)
        : supabase.from("receipts").select("*").eq("user_id", ownerId).is("dossier_id", null)
      ).order("created_at", { ascending: false }),
      (dossierId
        ? supabase.from("company_documents").select("*").eq("user_id", ownerId).eq("dossier_id", dossierId)
        : supabase.from("company_documents").select("*").eq("user_id", ownerId).is("dossier_id", null)
      ).order("created_at", { ascending: false }),
    ]);

    const result: ArchiveDoc[] = [];

    // Customer invoices
    for (const invoice of (invoiceRes.data ?? [])) {
      const clientRelation = Array.isArray(invoice.clients) ? invoice.clients[0] : invoice.clients;
      const client = clientRelation?.name ?? null;
      const total = Number(invoice.total ?? 0);
      result.push({
        id: `inv-${invoice.id}`,
        name: invoice.invoice_number || "Facture",
        type: "invoice",
        date: invoice.issue_date,
        addedAt: invoice.created_at,
        url: `/api/invoices/${invoice.id}/pdf?preview=1`,
        mime_type: "application/pdf",
        amount: total,
        client: client ?? undefined,
        subtitle: client ? `${client} · ${fmtAmt(total)}` : fmtAmt(total),
      });
    }

    // Receipts
    for (const rec of (recRes.data ?? [])) {
      const vendor = rec.ocr_data?.vendor_name ?? rec.ocr_data?.vendor ?? null;
      const amount = rec.ocr_data?.amount ?? null;
      result.push({
        id: `rec-${rec.id}`,
        name: vendor ? `${vendor} — ${new Date(rec.created_at).toLocaleDateString("fr-MA")}` : (rec.file_name ?? "Reçu"),
        type: "recu",
        date: rec.created_at,
        url: `/api/receipts/${rec.id}/content`,
        mime_type: rec.mime_type ?? undefined,
        file_name: rec.file_name,
        amount: amount ?? undefined,
        subtitle: amount != null ? `${Math.abs(amount).toLocaleString("fr-MA")} MAD` : rec.file_name ?? "",
        vendor: vendor ?? undefined,
        storage_path: rec.storage_path,
      });
    }

    // Company docs
    for (const cd of (cdRes.data ?? [])) {
      result.push({
        id: `cd-${cd.id}`,
        name: cd.name,
        type: "company_document",
        date: cd.created_at,
        url: `/api/archive/documents/${cd.id}/content`,
        mime_type: cd.mime_type,
        file_name: cd.file_name,
        subtitle: cd.document_category ?? "",
        document_category: cd.document_category,
        expiration_date: cd.expiration_date,
        notes: cd.notes,
        storage_path: cd.storage_path,
        archive_id: cd.archive_id,
        storage_provider: cd.storage_provider,
      });
    }

    result.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    setDocs(result);
    setLoading(false);
  }, [dossierId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);


  // ── Delete ────────────────────────────────────────────────────────────────

  async function deleteDoc(doc: ArchiveDoc) {
    if (!confirm("Supprimer ce document ?")) return;

    if (doc.type === "recu") {
      const realId = doc.id.replace("rec-", "");
      const { error } = await supabase.from("receipts").delete().eq("id", realId);
      if (error) { toast.error("Erreur lors de la suppression"); return; }
    } else if (doc.type === "company_document") {
      const realId = doc.id.replace("cd-", "");
      const response = await fetch(`/api/archive/documents/${realId}`, { method: "DELETE" });
      if (!response.ok) {
        const json = await response.json().catch(() => ({}));
        toast.error(json.error || "Erreur lors de la suppression");
        return;
      }
    }

    setDocs((prev) => prev.filter((d) => d.id !== doc.id));
    if (selected?.id === doc.id) setSelected(null);
    toast.success("Document supprimé");
  }

  return (
    <>
      {showUpload && (
        <UploadModal
          dossierId={dossierId}
          onClose={() => setShowUpload(false)}
          onUploaded={(doc) => { setDocs((prev) => [doc, ...prev]); setSelected(doc); }}
        />
      )}

      <div className="flex h-[calc(100%+32px)] w-[calc(100%+32px)] min-h-0 -m-4 overflow-hidden md:h-[calc(100%+34px)] md:w-[calc(100%+44px)] md:-mx-[22px] md:-mb-[16px] md:-mt-[18px]">

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between px-5 py-4">
            <div className="flex items-center gap-2.5"><div className="page-title-icon flex h-9 w-9 shrink-0 items-center justify-center"><NAVIGATION_ICONS.archive size={18} /></div><div><h1 className="text-[18px] font-medium leading-none text-[#1A1A2E]">Archive</h1><p className="mt-0.5 text-[11px] text-[#9CA3AF]">Documents et pièces justificatives</p></div></div>
            <button data-permission="document:create" onClick={() => setShowUpload(true)} className="workspace-action-filled flex items-center rounded-lg"><Plus size={13} />Ajouter un fichier</button>
          </header>
          {ownerId && <ArchiveExplorer key={ownerId + ":" + (dossierId || "main")} scope={ownerId + ":" + (dossierId || "main")} docs={docs} loading={loading} onOpen={(id) => {
            const doc = docs.find((item) => item.id === id);
            if (doc) { prefetchPreview(doc); setSelected(doc); }
          }} />}
        </div>

        {/* ── Right Panel ─────────────────────────────────────────────────── */}
        {selected && <div className="fixed inset-0 z-40 bg-black/20" onClick={() => setSelected(null)} />}
        <div role={selected ? "dialog" : undefined} aria-modal={selected ? true : undefined} aria-label="Aperçu du document" className={`${selected ? "block" : "hidden"} fixed inset-y-0 right-0 z-50 w-full max-w-[760px] overflow-hidden bg-white shadow-2xl`}>
          <div className="archive-preview-card h-full overflow-hidden border border-black/[0.08] bg-white">
            {selected ? (
              <PreviewPanel
                key={selected.id}
                doc={selected}
                onClose={() => setSelected(null)}
                onDelete={deleteDoc}
              />
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-center p-8">
                <FolderOpen size={56} className="text-[#6B7280]/20 mb-4" />
                <p className="text-[14px] font-medium text-[#6B7280]">Sélectionnez un document</p>
                <p className="text-[12px] text-[#6B7280]/60 mt-1">Cliquez sur un fichier pour le prévisualiser</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
