import { expect, it } from "vitest";
import { ledgerMonthWindow, nextCalendarDay, pilotRevenueTotals } from "./pilot-financial-report";

it("uses exclusive ends and reconciles independent billed and posted totals in cents", () => {
  expect(ledgerMonthWindow("2026-12", "2026-11-30"))
    .toEqual({ period: "2026-12", from: "2026-12-01", until: "2027-01-01" });
  expect(ledgerMonthWindow("2026-13", "2026-11-30").from).toBe("2026-11-01");
  expect(nextCalendarDay("2028-02-29")).toBe("2028-03-01");
  expect(pilotRevenueTotals([
    { date: "2026-10-31", billed: 1000, revenue: 500, documents: 1, foreignDocuments: 0, entries: 1 },
    { date: "2026-11-01", billed: 0.10, revenue: 0.30, documents: 1, foreignDocuments: 0, entries: 2 },
    { date: "2026-11-02", billed: 0.20, revenue: 0.01, documents: 1, foreignDocuments: 1, entries: 1 },
  ], "2026-11-01")).toEqual({ billed: 0.30, revenue: 0.31, drift: -0.01, documents: 2, ledgerRows: 3, foreignDocuments: 1 });
});
