import { describe, expect, it } from "vitest";
import { calculateInvoiceCorrection } from "./invoice-correction";
const source = { status: "sent", currency: "MAD", tax_rate: 20, subtotal: 6000, tax_amount: 1200, total: 7200, items: [{ description: "Conseil", quantity: 3, unit_price: 2000, amount: 6000, tva_rate: 20 }] };
describe("invoice corrections", () => {
  it("credits the extra day without rewriting the issued invoice", () => {
    const original = structuredClone(source);
    const correction = calculateInvoiceCorrection(source, { quantity: 2 });
    expect(correction.mode).toBe("credit_note");
    expect(correction.corrected).toMatchObject({ subtotal: 4000, tax_amount: 800, total: 4800 });
    expect(correction.credit).toMatchObject({ subtotal: 2000, tax_amount: 400, total: 2400 });
    expect(source).toEqual(original);
  });
  it("updates a draft without turning its reduction into a credit note", () => {
    const correction = calculateInvoiceCorrection({ ...source, status: "draft" }, { quantity: 2 });
    expect(correction).toMatchObject({ mode: "draft_update", corrected: { total: 4800 }, credit: null });
  });
  it("supports a full credit on explicit cancellation", () => {
    expect(calculateInvoiceCorrection(source, { cancel: true })).toMatchObject({ corrected: { total: 0 }, credit: { total: 7200 } });
  });
  it.each([{ quantity: 4 }, { tax_rate: 10, quantity: 2 }, { items: [{ description: "Autre service", quantity: 2, unit_price: 2000 }] }, { quantity: -1 }, { quantity: 3 }])("rejects unsafe or ineffective issued changes: %j", input => expect(() => calculateInvoiceCorrection(source, input)).toThrow());
  it("does not flatten discounts, currencies, mixed VAT or unknown rounding", () => {
    for (const patch of [{ discount_amount: 100 }, { currency: "EUR" }, { tax_amount: 1199 }, { items: [{ ...source.items[0], tva_rate: 10 }] }]) expect(() => calculateInvoiceCorrection({ ...source, ...patch }, { quantity: 2 })).toThrow();
  });
  it("requires an explicit line for a multi-line quantity change", () => {
    expect(() => calculateInvoiceCorrection({ ...source, items: [source.items[0], { ...source.items[0], description: "Autre" }], subtotal: 12000, tax_amount: 2400, total: 14400 }, { quantity: 2 })).toThrow("quelle ligne");
  });
});
