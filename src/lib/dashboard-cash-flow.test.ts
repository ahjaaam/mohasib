import { describe, expect, it } from "vitest";
import { summarizeDashboardCashFlow } from "./dashboard-cash-flow";

describe("Aperçu cash flow", () => {
  it("uses the exact custom dates, fills gaps, and keeps currencies separate", () => {
    const transactions = [
      { date: "2026-10-30", type: "income", amount: 99, category: null, currency: "MAD" },
      { date: "2026-10-31", type: "income", amount: 120.12, category: null, currency: null },
      { date: "2026-11-02", type: "expense", amount: -42.21, category: null, currency: "mad" },
      { date: "2026-11-02", type: "expense", amount: 21, category: "Virement interne", currency: "MAD" },
      { date: "2026-11-02", type: "income", amount: 5.26, category: null, currency: "EUR" },
      { date: "2026-11-03", type: "expense", amount: 99, category: null, currency: "MAD" },
    ];
    const range = { start: "2026-10-31", end: "2026-11-02" };
    const daily = summarizeDashboardCashFlow(transactions, { ...range, daily: true });
    expect(daily).toEqual([
      { currency: "EUR", incoming: 526, outgoing: 0, points: [
        { date: "2026-10-31", incoming: 0, outgoing: 0 },
        { date: "2026-11-01", incoming: 0, outgoing: 0 },
        { date: "2026-11-02", incoming: 526, outgoing: 0 },
      ] },
      { currency: "MAD", incoming: 12012, outgoing: 4221, points: [
        { date: "2026-10-31", incoming: 12012, outgoing: 0 },
        { date: "2026-11-01", incoming: 0, outgoing: 0 },
        { date: "2026-11-02", incoming: 0, outgoing: 4221 },
      ] },
    ]);
    expect(summarizeDashboardCashFlow(transactions, { ...range, daily: false })[1]).toEqual({
      currency: "MAD", incoming: 12012, outgoing: 4221, points: [
        { date: "2026-10-01", incoming: 12012, outgoing: 0 },
        { date: "2026-11-01", incoming: 0, outgoing: 4221 },
      ],
    });
  });
});
