import { describe, expect, it } from "vitest";
import { findUpcomingPaymentGap } from "./dashboard-summary-insights";

function invoice(dueDate: string, remaining: number, currency = "MAD") {
  return { dueDate, remaining, currency };
}

describe("cash needs by invoice due date", () => {
  it("finds a gap before a later receipt even when the weekly totals are positive", () => {
    expect(findUpcomingPaymentGap(
      [invoice("2026-12-01", 2_000), invoice("2026-12-04", 22_000)],
      [invoice("2026-12-02", 18_000), invoice("2026-12-03", 4_000)],
    )).toEqual({ currency: "MAD", paymentDate: "2026-12-02", receiptDate: "2026-12-04", cents: 1_600_000 });
  });

  it("uses the same currency and nets all invoices due on the same day", () => {
    expect(findUpcomingPaymentGap(
      [invoice("2026-12-02", 18_000), invoice("2026-12-04", 22_000, "EUR")],
      [invoice("2026-12-02", 18_000), invoice("2026-12-03", 2_000)],
    )).toBeNull();
  });

  it("ignores zero balances, invalid dates, and undated invoices", () => {
    expect(findUpcomingPaymentGap(
      [invoice("2026-12-04", 200)],
      [invoice("2026-12-02", 0), invoice("2026-11-31", 100), invoice("", 10)],
    )).toBeNull();
  });
});
