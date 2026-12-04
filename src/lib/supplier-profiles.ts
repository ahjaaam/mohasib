import { centimesNumber, nonNegative, outstandingCentimes, toCentimes } from "./finance/money";
import type { Receipt } from "@/types";

export interface SupplierSummary {
  key: string;
  name: string;
  receiptIds: string[];
  ice: string | null;
  fiscalId: string | null;
  rib: string | null;
  iban: string | null;
  invoiceCount: number;
  totalTtc: number;
  latestDate: string;
}

export function supplierNameKey(name: string) {
  return name.trim().toLocaleLowerCase("fr").replace(/\s+/g, " ");
}

export function supplierSummaries(receipts: Pick<Receipt, "id" | "status" | "ocr_data" | "created_at">[], includeNonSupplier = false): SupplierSummary[] {
  const suppliers = new Map<string, SupplierSummary>();

  for (const receipt of receipts) {
    if (receipt.status === "ignored" || (!includeNonSupplier && receipt.ocr_data.is_supplier_invoice === false)) continue;
    const name = (receipt.ocr_data.vendor_name ?? receipt.ocr_data.vendor ?? "").trim();
    if (!name) continue;

    const normalizedName = supplierNameKey(name);
    const ice = receipt.ocr_data.supplier_ice?.trim() || null;
    const existingEntry = [...suppliers.entries()].find(([, supplier]) =>
      supplier.key === normalizedName || Boolean(ice && supplier.ice === ice),
    );
    const key = existingEntry?.[0] ?? normalizedName;
    const date = receipt.ocr_data.date ?? receipt.created_at?.slice(0, 10) ?? "";
    const amount = Math.abs(Number(receipt.ocr_data.amount_ttc ?? receipt.ocr_data.amount ?? 0));
    const current = existingEntry?.[1];

    if (!current) {
      suppliers.set(key, {
        key,
        name,
        receiptIds: [receipt.id],
        ice,
        fiscalId: receipt.ocr_data.supplier_if?.trim() || null,
        rib: receipt.ocr_data.supplier_rib?.trim() || null,
        iban: receipt.ocr_data.supplier_iban?.trim() || null,
        invoiceCount: 1,
        totalTtc: amount,
        latestDate: date,
      });
      continue;
    }

    current.invoiceCount += 1;
    current.receiptIds.push(receipt.id);
    current.totalTtc += amount;
    current.ice ||= ice;
    current.fiscalId ||= receipt.ocr_data.supplier_if?.trim() || null;
    current.rib ||= receipt.ocr_data.supplier_rib?.trim() || null;
    current.iban ||= receipt.ocr_data.supplier_iban?.trim() || null;
    if (date > current.latestDate) {
      current.latestDate = date;
      current.name = name;
    }
  }

  return [...suppliers.values()].sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

// These are the recorded purchase balances used in payment tracking. Credit
// notes stay separate: their allocation is not represented in these fields.
export function supplierDocumentBalance(receipt: Pick<Receipt, "ocr_data" | "status">, today: string) {
  const ocr = receipt.ocr_data;
  const rawTotal = toCentimes(ocr.amount_ttc ?? ocr.amount ?? 0);
  const totalCents = rawTotal < BigInt(0) ? -rawTotal : rawTotal;
  const total = centimesNumber(totalCents);
  const eligible = receipt.status === "matched" && ocr.document_type !== "avoir";
  const paidCents = nonNegative(toCentimes(ocr.montant_paye ?? 0));
  const paid = centimesNumber(paidCents);
  const remaining = !eligible ? null : ocr.payment_status === "paid" ? 0 : centimesNumber(outstandingCentimes(totalCents, paidCents));
  return {
    total,
    paid,
    remaining,
    overdue: remaining !== null && remaining > 0 && Boolean(ocr.due_date && ocr.due_date < today),
    currency: (ocr.currency || "MAD").toUpperCase(),
  };
}
