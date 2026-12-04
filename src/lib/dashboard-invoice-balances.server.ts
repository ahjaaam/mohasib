import "server-only";

import type { Receipt } from "@/types";
import { normalizeDocumentType } from "@/lib/document-classification";
import { can } from "@/lib/rbac";
import type { createClient } from "@/lib/supabase/server";
import { supplierDocumentBalance } from "@/lib/supplier-profiles";
import { businessDate, isFinancialDate } from "./finance/period";
import type { InvoiceQueueItem, OpenInvoice } from "./dashboard-invoice-balances";

type Db = Awaited<ReturnType<typeof createClient>>;
type Draft = { total: number; currency: string | null; issue_date: string };
type Purchase = Pick<Receipt, "status" | "ocr_data" | "approval_status" | "created_at">;
type Dated<T> = T & { date: string };
type Context = { userId: string; companyId: string; scope: "business" };

async function readPages<T>(
  query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { code: string } | null }>,
) {
  const rows: T[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await query(offset, offset + pageSize - 1);
    if (error || !data) {
      console.error("[dashboard invoice balances] Query failed", error?.code);
      return null;
    }
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export async function loadDashboardInvoiceEvidence(db: Db, context: Context, ownerId: string, today: string) {
  const [canReadInvoices, canCreateInvoice, canReadPurchases, canReadAccounting, canUpload] = await Promise.all([
    can(context, "invoice", "read"),
    can(context, "invoice", "create"),
    can(context, "document", "read"),
    can(context, "accounting", "read"),
    can(context, "document", "create"),
  ]);
  const [drafts, purchases] = await Promise.all([
    canReadInvoices && canReadAccounting ? readPages<Draft>((from, to) => db.from("invoices")
      .select("total,currency,issue_date").eq("user_id", ownerId).is("dossier_id", null)
      .eq("status", "draft").or("invoice_type.eq.facture,invoice_type.is.null")
      .order("id").range(from, to).returns<Draft[]>()) : null,
    canReadPurchases && canReadAccounting ? readPages<Purchase>((from, to) => db.from("receipts")
      .select("status,ocr_data,approval_status,created_at").eq("user_id", ownerId).is("dossier_id", null)
      .eq("document_area", "purchase").in("status", ["matched", "pending"])
      .order("id").range(from, to).returns<Purchase[]>()) : null,
  ]);

  const supplierInvoices: Dated<OpenInvoice>[] = [];
  const supplierQueue: Dated<InvoiceQueueItem>[] = [];
  for (const purchase of purchases ?? []) {
    const ocr = purchase.ocr_data;
    if (!ocr || ocr.is_supplier_invoice === false || (ocr.document_type && normalizeDocumentType(ocr.document_type) !== "invoice")) continue;

    const balance = supplierDocumentBalance(purchase, today);
    const date = isFinancialDate(ocr.date) ? ocr.date : businessDate(new Date(purchase.created_at));
    if (balance.remaining !== null) {
      supplierInvoices.push({ remaining: balance.remaining, dueDate: ocr.due_date, currency: balance.currency, date });
    } else {
      supplierQueue.push({
        amount: balance.total,
        currency: balance.currency,
        status: purchase.approval_status === "pending" ? "approval" : "review",
        date,
      });
    }
  }

  return {
    drafts: drafts?.map(({ total, currency, issue_date }): Dated<InvoiceQueueItem> => ({
      amount: total, currency: currency ?? "MAD", status: "draft", date: issue_date,
    })) ?? null,
    supplier: purchases ? { invoices: supplierInvoices, queue: supplierQueue } : null,
    canCreateInvoice: canReadInvoices && canCreateInvoice,
    canUpload: canReadPurchases && canUpload,
    canReadPurchases: canReadPurchases && canReadAccounting,
  };
}
