import { describe, expect, it } from "vitest";
import { calculateCustomerReceivables, receivablesToday, type ReceivableDocument, type ReceivablePayment } from "./customer-receivables";

const NOW = new Date("2026-10-30T12:00:00Z");
const document = (changes: Partial<ReceivableDocument> = {}): ReceivableDocument => ({
  id: "invoice-1", client_id: "customer-1", invoice_number: "F-001", invoice_type: "facture",
  linked_invoice_id: null, issue_date: "2026-09-01", due_date: "2026-10-01", total: 10_000,
  currency: "MAD", status: "sent", ...changes,
});
const payment = (changes: Partial<ReceivablePayment> = {}): ReceivablePayment => ({
  id: "payment-1", invoice_id: "invoice-1", montant: 4_000, date_paiement: "2026-10-10",
  allocation_status: "confirmed", payment_type: "encaissement", ...changes,
});
const credit = (changes: Partial<ReceivableDocument> = {}) => document({
  id: "credit-1", invoice_number: "AV-001", invoice_type: "avoir_client", linked_invoice_id: "invoice-1", total: 1_000, ...changes,
});

describe("current customer receivables", () => {
  it("deducts a confirmed partial payment and retains older outstanding invoices", () => {
    const result = calculateCustomerReceivables([document()], [payment()], NOW);
    expect(result).toMatchObject({ status: "ok", as_of: "2026-10-30", outstanding: 6_000, overdue: 6_000, outstanding_count: 1, overdue_count: 1 });
    expect(result.invoices[0]).toMatchObject({ received: 4_000, remaining: 6_000, settlement: "partial" });
  });

  it("counts evidence once, including when an allocation is also mirrored in invoice fields", () => {
    const cached = { ...document({ status: "paid" }), montant_recu: 10_000, montant_paye: 10_000, reste_a_payer: 0 };
    const result = calculateCustomerReceivables([cached], [payment(), payment()], NOW);
    expect(result.invoices[0]).toMatchObject({ received: 4_000, payment_count: 1, remaining: 6_000 });
  });

  it("does not treat a paid status without confirmed evidence as a zero balance", () => {
    expect(calculateCustomerReceivables([document({ status: "paid" })], [], NOW).outstanding).toBe(10_000);
  });

  it("uses the latest confirmed receipt date and ignores ineligible payments", () => {
    const result = calculateCustomerReceivables([document()], [
      payment({ id: "latest", date_paiement: "2026-10-20" }),
      payment(),
      payment({ id: "suggested", date_paiement: "2026-10-25", allocation_status: "suggested" }),
      payment({ id: "rejected", date_paiement: "2026-10-26", allocation_status: "rejected" }),
      payment({ id: "outgoing", date_paiement: "2026-10-27", payment_type: "decaissement" }),
      payment({ id: "future", date_paiement: "2026-10-31" }),
    ], NOW);
    expect(result.outstanding).toBe(2_000);
    expect(result.invoices[0].last_payment_date).toBe("2026-10-20");
  });

  it("deducts linked finalized credits separately from money received", () => {
    const result = calculateCustomerReceivables([document(), credit()], [payment()], NOW);
    expect(result.invoices[0]).toMatchObject({ total: 10_000, received: 4_000, credited: 1_000, remaining: 5_000, credit_note_ids: ["credit-1"] });
    expect(result.invoice_count).toBe(1);
    expect(result.overdue).toBe(5_000);
  });

  it("does not deduct a draft or cancelled credit", () => {
    const result = calculateCustomerReceivables([document(), credit({ status: "draft" }), credit({ id: "cancelled", status: "cancelled" })], [], NOW);
    expect(result.outstanding).toBe(10_000);
  });

  it("never transfers unlinked or mismatched-customer credits to another invoice", () => {
    const result = calculateCustomerReceivables([document(), credit({ linked_invoice_id: null }), credit({ id: "wrong-customer", client_id: "customer-2" })], [], NOW);
    expect(result.outstanding).toBe(10_000);
    expect(result.unapplied_credit).toBe(2_000);
    expect(result.warnings).toHaveLength(1);
  });

  it("settles an invoice with a full linked credit without claiming cash was received", () => {
    const result = calculateCustomerReceivables([document(), credit({ total: 10_000 })], [], NOW);
    expect(result.invoices[0]).toMatchObject({ received: 0, credited: 10_000, remaining: 0, settlement: "settled", overdue: false });
    expect(result.outstanding_count).toBe(0);
  });

  it("caps over-settlement at zero and flags the excess instead of offsetting another customer", () => {
    const result = calculateCustomerReceivables([document(), credit({ total: 12_000 }), document({ id: "invoice-2", client_id: "customer-2", total: 500 })], [], NOW);
    expect(result.outstanding).toBe(500);
    expect(result.warnings).toHaveLength(1);
  });

  it("excludes drafts, cancelled invoices, quotes, proformas and future invoices", () => {
    const result = calculateCustomerReceivables([
      document({ status: "draft" }), document({ id: "cancelled", status: "cancelled" }),
      document({ id: "quote", invoice_type: "devis" }), document({ id: "proforma", invoice_type: "proforma" }),
      document({ id: "future", issue_date: "2026-10-31" }),
    ], [], NOW);
    expect(result).toMatchObject({ status: "empty", outstanding: 0, invoice_count: 0 });
  });

  it("treats due today and missing due dates as outstanding but not overdue", () => {
    const result = calculateCustomerReceivables([document({ due_date: "2026-10-30" }), document({ id: "no-due", due_date: null })], [], NOW);
    expect(result).toMatchObject({ outstanding: 20_000, overdue: 0, overdue_count: 0 });
  });

  it("preserves centimes when summing several invoices and payments", () => {
    const result = calculateCustomerReceivables([document({ total: "0.30" }), document({ id: "invoice-2", total: "0.20" })], [payment({ montant: "0.10" })], NOW);
    expect(result.outstanding).toBe(0.4);
    expect(result.invoices[0].remaining).toBe(0.2);
  });

  it("refuses mixed currencies rather than presenting their sum as MAD", () => {
    expect(() => calculateCustomerReceivables([document({ currency: "EUR" })], [], NOW)).toThrow("devises");
  });

  it.each(["not-a-number", "", " ", -1])("rejects corrupt monetary evidence: %s", (total) => {
    expect(() => calculateCustomerReceivables([document({ total })], [], NOW)).toThrow();
  });

  it("rejects malformed dates instead of assigning today's date", () => {
    expect(() => calculateCustomerReceivables([document({ due_date: "2026-02-30" })], [], NOW)).toThrow();
    expect(() => calculateCustomerReceivables([document()], [payment({ date_paiement: "unknown" })], NOW)).toThrow();
  });

  it("uses the Casablanca calendar date at a UTC month boundary", () => {
    expect(receivablesToday(new Date("2026-10-31T23:30:00Z"))).toBe("2026-11-01");
  });
});
