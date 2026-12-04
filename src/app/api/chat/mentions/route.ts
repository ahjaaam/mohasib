import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import type { GlobalSearchResult } from "@/lib/global-search";

const PER_KIND_LIMIT = 4;

function searchTerm(value: string) {
  return value.slice(0, 60).replace(/[,()%_\\]/g, " ").replace(/\s+/g, " ").trim();
}

function amount(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toLocaleString("fr-MA", { maximumFractionDigits: 2 })} MAD` : "";
}

function scopedHref(dossierId: string | null | undefined, section: string, query: Record<string, string>) {
  const params = new URLSearchParams(query);
  return dossierId
    ? `/comptable-pro/dossiers/${dossierId}/${section}?${params.toString()}`
    : `/${section}?${params.toString()}`;
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ results: [] }, { status: 401 });

  const ownerId = await resolveAccountOwnerId(user.id);
  const query = searchTerm(request.nextUrl.searchParams.get("q") ?? "");
  const dossierId = request.nextUrl.searchParams.get("dossier_id")?.trim() || null;
  const fastOnly = request.nextUrl.searchParams.get("fast") === "1";

  if (dossierId) {
    const { data: dossier } = await supabase.from("dossiers").select("id").eq("id", dossierId).maybeSingle();
    if (!dossier) return NextResponse.json({ results: [] }, { status: 403 });
  }

  const pattern = `%${query}%`;
  let clients = supabase.from("clients").select("id,name,email,phone,ice,dossier_id").order("name").limit(PER_KIND_LIMIT);
  let invoices = supabase.from("invoices").select("id,invoice_number,status,total,dossier_id,clients(name)").order("created_at", { ascending: false }).limit(PER_KIND_LIMIT);
  let transactions = supabase.from("transactions").select("id,description,category,fournisseur,ice_fournisseur,amount,date,dossier_id").order("date", { ascending: false }).limit(PER_KIND_LIMIT);
  let documents = supabase.from("company_documents").select("id,name,file_name,document_category,dossier_id").order("created_at", { ascending: false }).limit(PER_KIND_LIMIT);
  let receipts = supabase.from("receipts").select("id,file_name,ocr_data,dossier_id,created_at").order("created_at", { ascending: false }).limit(PER_KIND_LIMIT);
  let dossiers = supabase.from("dossiers").select("id,raison_sociale,ice,contact_nom").eq("fiduciaire_user_id", ownerId).order("raison_sociale").limit(PER_KIND_LIMIT);

  if (dossierId) {
    clients = clients.eq("dossier_id", dossierId);
    invoices = invoices.eq("dossier_id", dossierId);
    transactions = transactions.eq("dossier_id", dossierId);
    documents = documents.eq("dossier_id", dossierId);
    receipts = receipts.eq("dossier_id", dossierId);
  } else {
    clients = clients.eq("user_id", ownerId).is("dossier_id", null);
    invoices = invoices.eq("user_id", ownerId).is("dossier_id", null);
    transactions = transactions.eq("user_id", ownerId).is("dossier_id", null);
    documents = documents.eq("user_id", ownerId).is("dossier_id", null);
    receipts = receipts.eq("user_id", ownerId).is("dossier_id", null);
  }

  if (query) {
    clients = clients.or(`name.ilike.${pattern},email.ilike.${pattern},phone.ilike.${pattern},ice.ilike.${pattern}`);
    invoices = invoices.or(`invoice_number.ilike.${pattern},notes.ilike.${pattern}`);
    transactions = transactions.or(`description.ilike.${pattern},category.ilike.${pattern},fournisseur.ilike.${pattern},ice_fournisseur.ilike.${pattern}`);
    documents = documents.or(`name.ilike.${pattern},file_name.ilike.${pattern},document_category.ilike.${pattern}`);
    receipts = receipts.or(`file_name.ilike.${pattern},ocr_data->>vendor_name.ilike.${pattern},ocr_data->>vendor.ilike.${pattern}`);
    dossiers = dossiers.or(`raison_sociale.ilike.${pattern},ice.ilike.${pattern},contact_nom.ilike.${pattern}`);
  }

  const [clientResponse, invoiceResponse, transactionResponse, documentResponse, receiptResponse, dossierResponse] = await Promise.all([
    clients,
    invoices,
    fastOnly ? Promise.resolve({ data: [] }) : transactions,
    fastOnly ? Promise.resolve({ data: [] }) : documents,
    fastOnly ? Promise.resolve({ data: [] }) : receipts,
    dossiers,
  ]);

  const results: GlobalSearchResult[] = [];
  for (const client of clientResponse.data ?? []) {
    results.push({
      id: client.id,
      kind: "client",
      label: client.name,
      description: [client.email, client.phone, client.ice ? `ICE ${client.ice}` : null].filter(Boolean).join(" · ") || "Client",
      href: scopedHref(client.dossier_id, "clients", { search: client.name }),
    });
  }
  for (const invoice of invoiceResponse.data ?? []) {
    const client = Array.isArray(invoice.clients) ? invoice.clients[0] : invoice.clients;
    results.push({
      id: invoice.id,
      kind: "invoice",
      label: invoice.invoice_number,
      description: [client?.name, amount(invoice.total), invoice.status].filter(Boolean).join(" · ") || "Facture",
      href: invoice.dossier_id ? scopedHref(invoice.dossier_id, "factures", { q: invoice.invoice_number }) : `/factures/${invoice.id}`,
    });
  }
  for (const transaction of transactionResponse.data ?? []) {
    if (transaction.fournisseur?.trim()) {
      results.push({
        id: `transaction-supplier-${transaction.id}`,
        kind: "supplier",
        label: transaction.fournisseur.trim(),
        description: transaction.ice_fournisseur ? `Fournisseur · ICE ${transaction.ice_fournisseur}` : "Fournisseur",
        href: scopedHref(transaction.dossier_id, "transactions", { search: transaction.fournisseur.trim() }),
      });
    }
    results.push({
      id: transaction.id,
      kind: "transaction",
      label: transaction.description,
      description: [transaction.category, amount(transaction.amount), transaction.date].filter(Boolean).join(" · "),
      href: scopedHref(transaction.dossier_id, "transactions", { search: transaction.description }),
    });
  }
  for (const document of documentResponse.data ?? []) {
    results.push({
      id: document.id,
      kind: "document",
      label: document.name,
      description: document.document_category || document.file_name || "Document",
      href: scopedHref(document.dossier_id, "archive", { search: document.name }),
    });
  }
  for (const receipt of receiptResponse.data ?? []) {
    const ocr = (receipt.ocr_data ?? {}) as Record<string, unknown>;
    const vendor = String(ocr.vendor_name ?? ocr.vendor ?? "").trim();
    if (vendor) {
      results.push({
        id: `receipt-supplier-${receipt.id}`,
        kind: "supplier",
        label: vendor,
        description: "Fournisseur · Document d’achat",
        href: scopedHref(receipt.dossier_id, "notes-de-frais", { search: vendor }),
      });
    }
    results.push({
      id: `receipt-${receipt.id}`,
      kind: "document",
      label: receipt.file_name || vendor || "Reçu",
      description: vendor ? `Reçu · ${vendor}` : "Reçu fournisseur",
      href: scopedHref(receipt.dossier_id, "notes-de-frais", { search: vendor || receipt.file_name || "" }),
    });
  }
  if (!dossierId) {
    for (const dossier of dossierResponse.data ?? []) {
      results.push({
        id: dossier.id,
        kind: "dossier",
        label: dossier.raison_sociale,
        description: [dossier.ice ? `ICE ${dossier.ice}` : null, dossier.contact_nom].filter(Boolean).join(" · ") || "Dossier client",
        href: `/comptable-pro/dossiers/${dossier.id}/tableau-de-bord`,
      });
    }
  }

  const normalized = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr");
  const deduplicated = Array.from(new Map(results.map((result) => [`${result.kind}:${normalized(result.label)}`, result])).values());
  return NextResponse.json({ results: deduplicated.slice(0, 24) }, { headers: { "Cache-Control": "private, no-store" } });
}
