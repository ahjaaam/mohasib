import { describe, expect, it } from "vitest";
import type { Receipt } from "@/types";
import { supplierDocumentBalance, supplierSummaries } from "./supplier-profiles";

function receipt(id: string, ocr: Partial<Receipt["ocr_data"]> = {}, status: Receipt["status"] = "matched"): Receipt {
  return {
    id, user_id: "owner", dossier_id: null, transaction_id: null, storage_path: null,
    file_name: `${id}.pdf`, mime_type: "application/pdf", status, document_area: "purchase",
    ocr_data: { vendor_name: "Atlas SARL", amount: -120, date: "2026-10-01", due_date: "2026-10-31", ...ocr },
    created_at: "2026-10-01T12:00:00Z", updated_at: "2026-10-01T12:00:00Z",
  };
}

const today = "2026-11-02";

describe("supplier profiles", () => {
  it("groups spelling variants and preserves receipt anchors for existing profile links", () => {
    const old = receipt("old", { vendor_name: " Atlas   SARL " });
    const recent = receipt("recent", { vendor_name: "atlas sarl", date: "2026-11-01" });
    const groups = supplierSummaries([recent, old]);
    expect(groups).toHaveLength(1);
    expect(groups[0].receiptIds).toContain("old");
    expect(groups[0].receiptIds).toContain("recent");
    expect(groups[0].latestDate).toBe("2026-11-01");
  });

  it("groups renamed suppliers by ICE and retains known coordinates", () => {
    const groups = supplierSummaries([
      receipt("new", { vendor_name: "Atlas Distribution", supplier_ice: "123" }),
      receipt("old", { supplier_ice: "123", supplier_if: "456", supplier_rib: "789" }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ ice: "123", fiscalId: "456", rib: "789", invoiceCount: 2 });
  });

  it("excludes ignored documents, unnamed suppliers and non-supplier expenses", () => {
    expect(supplierSummaries([
      receipt("ignored", {}, "ignored"), receipt("expense", { is_supplier_invoice: false }),
      receipt("unnamed", { vendor_name: "" }), receipt("valid"),
    ]).flatMap(supplier => supplier.receiptIds)).toEqual(["valid"]);
  });

  it("calculates a partial balance from signed expenses and recorded payments", () => {
    expect(supplierDocumentBalance(receipt("partial", { montant_paye: 20 }), today))
      .toMatchObject({ total: 120, paid: 20, remaining: 100, overdue: true, currency: "MAD" });
  });

  it("respects paid status even when a legacy payment amount is absent", () => {
    expect(supplierDocumentBalance(receipt("paid", { payment_status: "paid" }), today))
      .toMatchObject({ remaining: 0, overdue: false });
  });

  it("keeps pending documents and credit notes out of balances", () => {
    expect(supplierDocumentBalance(receipt("pending", {}, "pending"), today).remaining).toBeNull();
    expect(supplierDocumentBalance(receipt("credit", { document_type: "avoir" }), today).remaining).toBeNull();
  });

  it("handles centime precision, overpayment and separate currencies", () => {
    expect(supplierDocumentBalance(receipt("rounded", { amount_ttc: 0.3, montant_paye: 0.1, currency: "eur" }), today))
      .toMatchObject({ total: 0.3, remaining: 0.2, currency: "EUR" });
    expect(supplierDocumentBalance(receipt("overpaid", { montant_paye: 150 }), today).remaining).toBe(0);
  });

  it("does not mark invoices due today or without a due date as overdue", () => {
    expect(supplierDocumentBalance(receipt("today", { due_date: today }), today).overdue).toBe(false);
    expect(supplierDocumentBalance(receipt("undated", { due_date: null }), today).overdue).toBe(false);
  });
});
