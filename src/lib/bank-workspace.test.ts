import { describe, expect, it } from "vitest";
import {
  isBankMovementUncategorized,
  isIncomeAwaitingReconciliation,
  isOutgoingMovementWithoutAttachedEvidence,
  isRecognizedInternalTransfer,
  canReviewWithoutInvoice,
  isTransactionAwaitingInvoice,
  transactionNeedsAttention,
} from "./bank-workspace";

describe("bank workspace action definitions", () => {
  it("keeps both incoming and outgoing payments pending until fully matched", () => {
    for (const type of ["income", "expense"]) {
      const movement = { type, amount: 1000, category: "Services" };
      expect(transactionNeedsAttention(movement, 0)).toBe(true);
      expect(transactionNeedsAttention(movement, 600)).toBe(true);
      expect(transactionNeedsAttention(movement, 1000)).toBe(false);
    }
  });

  it("requires explicit verification to process fees and transfers without invoices", () => {
    for (const category of ["Banque", "Charges bancaires", "Virement interne", "Transfert interne"]) {
      const movement = { type: "expense", amount: 120, category };
      expect(canReviewWithoutInvoice(movement)).toBe(true);
      expect(transactionNeedsAttention(movement, 0)).toBe(true);
      expect(transactionNeedsAttention({ ...movement, invoice_not_required: true }, 0)).toBe(false);
    }
  });

  it("does not carry a no-invoice exception over to a purchase category", () => {
    const movement = { type: "expense", amount: 120, category: "Achats", invoice_not_required: true };
    expect(canReviewWithoutInvoice(movement)).toBe(false);
    expect(isTransactionAwaitingInvoice(movement, 0)).toBe(true);
    expect(canReviewWithoutInvoice({ type: "income", category: "Banque" })).toBe(false);
  });

  it("keeps a fully matched transaction pending if it needs categorisation", () => {
    expect(transactionNeedsAttention({ type: "expense", amount: 120, category: "Autre dépense" }, 120)).toBe(true);
  });
  it("counts only the unallocated remainder of an incoming movement", () => {
    const movement = { type: "income", amount: 1_000 };
    expect(isIncomeAwaitingReconciliation(movement, 0)).toBe(true);
    expect(isIncomeAwaitingReconciliation(movement, 600)).toBe(true);
    expect(isIncomeAwaitingReconciliation(movement, 1_000)).toBe(false);
  });

  it("does not describe every outgoing movement as missing a document", () => {
    expect(isOutgoingMovementWithoutAttachedEvidence({ type: "expense", vat_status: "pending_evidence" }, 0)).toBe(true);
    expect(isOutgoingMovementWithoutAttachedEvidence({ type: "expense", vat_status: "eligible" }, 0)).toBe(false);
    expect(isOutgoingMovementWithoutAttachedEvidence({ type: "expense", vat_status: "pending_evidence" }, 1)).toBe(false);
  });

  it("recognizes generic categories and internal transfers", () => {
    expect(isBankMovementUncategorized({ category: "Autre dépense" })).toBe(true);
    expect(isBankMovementUncategorized({ category: "Transport" })).toBe(false);
    expect(isRecognizedInternalTransfer({ category: "Virement interne" })).toBe(true);
    expect(isRecognizedInternalTransfer({ category: "Ventes" })).toBe(false);
  });
});
