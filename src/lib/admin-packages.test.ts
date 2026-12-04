import { describe, expect, it } from "vitest";
import { newPackageQuote, parsePackageQuote, resolveAccountQuote } from "./admin-packages";
import { ANNUAL_DISCOUNT_RATE, SIGNUP_PLANS } from "./signup-plans";
import { DEFAULT_PRICING_CONFIGURATION } from "./pricing";
describe("current admin package catalogue", () => {
  it.each(SIGNUP_PLANS)("uses public price and discount for $name", plan => {
    const quote = newPackageQuote(plan.id);
    expect(quote.monthly).toBe(plan.price);
    expect(quote.annual).toBe(plan.price * 12 * (1 - ANNUAL_DISCOUNT_RATE));
  });
  it("takes standard entitlements from the catalogue, never client values", () => {
    const input = { ...newPackageQuote("business"), monthly: 1, annual: 1, limits: { ...newPackageQuote("custom").limits, ocr: -1, users: 100 } };
    expect(parsePackageQuote(input)).toMatchObject({ monthly: 690, annual: 6624, limits: { ocr: 400, users: 3 } });
    expect(newPackageQuote("essentiel").limits).toMatchObject({ ocr: 100, bank: false, exports: false });
    expect(newPackageQuote("free").limits).toMatchObject({ ocr: 0, users: 1, avoirs: true });
  });
  it("preserves an explicitly negotiated monthly and annual price", () => {
    const input = { ...newPackageQuote("custom"), monthly: 1500, annual: 16000, limits: { ...newPackageQuote("custom").limits, dossiers: 25, users: 12 } };
    expect(parsePackageQuote(input)).toEqual(input);
  });
  it("rejects invalid custom quotes and fractional limits", () => {
    expect(parsePackageQuote({ ...newPackageQuote("custom"), monthly: -1 })).toBeNull();
    expect(parsePackageQuote({ ...newPackageQuote("custom"), limits: { ...newPackageQuote("custom").limits, users: 1.5 } })).toBeNull();
    expect(parsePackageQuote({ ...newPackageQuote("custom"), reason: " " })).toBeNull();
    expect(resolveAccountQuote(null)).toBeNull();
  });
  it("keeps legacy quote amounts and discount on renewal", () => {
    expect(resolveAccountQuote(DEFAULT_PRICING_CONFIGURATION)).toMatchObject({ legacy: true, monthly: 299, annual: 3229, plan: "entreprise" });
  });
});
