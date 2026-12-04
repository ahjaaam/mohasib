import { describe, expect, it } from "vitest";
import { invoiceVatBreakdown } from "./tva-invoice-aggregation";
import { emailFingerprint, invoicePreviewAmounts, reminderText, validateWorkflowDates } from "./chat-workflows";

describe("reviewed invoice amounts", () => {
  it("calculates three consulting days and multiple lines in centimes", () => {
    const result = invoicePreviewAmounts({ items: [{ description: "Conseil", quantity: 3, unit_price: 2000 }, { description: "Frais", quantity: 1, unit_price: 12.35 }] }, 20);
    expect(result).toMatchObject({ subtotal: 6012.35, tax_amount: 1202.47, total: 7214.82 });
    expect(result.items[0]).toMatchObject({ quantity: 3, unit_price: 2000, amount: 6000 });
  });
  it("supports the existing global TTC input without multiplying it by quantity", () => {
    const result = invoicePreviewAmounts({ amount: 7200, amount_basis: "TTC", quantity: 3 }, 20);
    expect(result).toMatchObject({ subtotal: 6000, tax_amount: 1200, total: 7200 });
    expect(result.items[0].unit_price).toBe(2000);
  });
  it.each([NaN, -1, 0, Infinity, 1e12])("rejects invalid or excessive global amount %s", (amount) => {
    expect(() => invoicePreviewAmounts({ amount }, 20)).toThrow();
  });
  it("rejects invalid quantities, descriptions and tax rates", () => {
    expect(() => invoicePreviewAmounts({ items: [{ description: "Conseil", quantity: -1, unit_price: 100 }] }, 20)).toThrow();
    expect(() => invoicePreviewAmounts({ items: [{ description: "", quantity: 1, unit_price: 100 }] }, 20)).toThrow();
    expect(() => invoicePreviewAmounts({ amount: 100 }, 99)).toThrow();
  });
  it("rejects impossible dates and due dates before issue", () => {
    expect(() => validateWorkflowDates("2026-11-02", "2026-10-31")).toThrow();
    expect(() => validateWorkflowDates("2026-11-02", "2026-11-31")).toThrow();
    expect(() => validateWorkflowDates("2026-11-02", "2026-12-15")).not.toThrow();
  });
});
describe("chat invoice discounts and mixed VAT", () => {
  const items = [{ description: "Conseil", quantity: 2, unit_price: 1000, tva_rate: 20 }, { description: "Autre prestation", quantity: 1, unit_price: 500, tva_rate: 10 }];
  it("calculates each line VAT and a percentage discount once, before tax", () => {
    const result = invoicePreviewAmounts({ items, discount_type: "remise_commerciale", discount_mode: "percent", discount_value: 10 }, 20);
    expect(result).toMatchObject({ subtotal: 2500, discount_amount: 250, tax_rate: 18, tax_amount: 405, total: 2655 });
    expect(result.items.map(i => i.tva_rate)).toEqual([20, 10]);
    const breakdown = invoiceVatBreakdown(result);
    expect(breakdown.map(i => i.tax).reduce((a, b) => a + b, 0)).toBe(405);
  });
  it("supports a fixed HT discount and settlement discount using the editor calculation", () => {
    const result = invoicePreviewAmounts({ items, discount_type: "escompte", discount_mode: "amount", discount_value: 100 }, 20);
    expect(result).toMatchObject({ subtotal: 2500, discount_amount: 100, tax_amount: 432, total: 2832, discount_type: "escompte" });
  });
  it("retains a zero-rated treatment and defaults only unspecified line rates", () => {
    const result = invoicePreviewAmounts({ items: [{ description: "Export", quantity: 1, unit_price: 100, tva_rate: 0 }, { description: "Service", quantity: 1, unit_price: 100 }], vat_treatment: "exempt_with_deduction" }, 20);
    expect(result).toMatchObject({ tax_amount: 20, total: 220, vat_treatment: "exempt_with_deduction" });
  });
  it.each([{ discount_value: -1 }, { discount_value: 101 }, { discount_mode: "amount", discount_value: 2501 }, { discount_type: "unknown" }, { discount_mode: "unknown" }, { discount_value: Infinity }, { vat_treatment: "invented" }])("rejects invalid financial options %j", options => {
    expect(() => invoicePreviewAmounts({ items, ...options }, 20)).toThrow();
  });
  it("rejects invalid line VAT instead of replacing it with the common rate", () => {
    expect(() => invoicePreviewAmounts({ items: [{ ...items[0], tva_rate: 99 }] }, 20)).toThrow("TVA");
  });
});
describe("payment reminder evidence", () => {
  const invoices = [{ id: "b", number: "F2", remaining: 500, received: 200, credited: 100, due_date: "2026-10-01" }, { id: "a", number: "F1", remaining: 30.25, received: 0, credited: 0, due_date: "2026-09-01" }];
  it("fingerprints evidence independently of ordering and detects a partial payment", () => {
    expect(emailFingerprint(invoices)).toBe(emailFingerprint([...invoices].reverse()));
    expect(emailFingerprint(invoices)).not.toBe(emailFingerprint([{ ...invoices[0], remaining: 400, received: 300 }, invoices[1]]));
  });
  it("uses remaining balances and includes each invoice with a gentle request", () => {
    const text = reminderText("Atlas", invoices, "Société", "friendly");
    expect(text).toContain("F2"); expect(text).toContain("F1"); expect(text).toContain("530,25 MAD");
    expect(text).toContain("date de règlement prévue"); expect(text).not.toContain("800,00");
  });
});
