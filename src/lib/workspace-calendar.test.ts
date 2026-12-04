import { describe, expect, it } from "vitest";
import { declarationEvents, monthlyTotals, type CalendarFlow } from "./workspace-calendar";

describe("workspace financial calendar", () => {
  it("keeps forecast and invoice amounts separate and totals each currency independently", () => {
    const invoice: CalendarFlow = {
      id: "client-1", date: "2026-11-15", title: "Facture 1", href: "/factures/1",
      kind: "in", source: "client", amount: 10.12, currency: "MAD",
    };
    const totals = monthlyTotals([
      invoice,
      { ...invoice, id: "client-2", amount: 0.18 },
      { ...invoice, id: "client-3", amount: 30, date: null },
      { ...invoice, id: "client-4", amount: 40, date: "2026-12-01" },
      { ...invoice, id: "forecast-1", source: "treasury" },
      { ...invoice, id: "supplier-1", kind: "out", source: "supplier", amount: 50, currency: "EUR" },
      { ...invoice, id: "supplier-2", kind: "out", source: "supplier", amount: 90, currency: "MAD" },
    ], "2026-11");

    expect([...totals.in.invoices]).toEqual([["MAD", 1030]]);
    expect([...totals.in.treasury]).toEqual([["MAD", 1012]]);
    expect([...totals.out.invoices]).toEqual([["EUR", 5000], ["MAD", 9000]]);
  });

  it("shows existing quarterly dates across years and includes valid custom dates in their month", () => {
    const saved = [
      { id: "closing", title: "Clôture comptable", date: "2027-03-12", link: "javascript:alert(1)" },
      { id: "invalid", title: "Date invalide", date: "2027-02-30" },
    ];
    expect(declarationEvents(saved, "2026-12")).toMatchObject([{ date: "2026-12-31", source: "automatic" }]);
    expect(declarationEvents(saved, "2027-03")).toMatchObject([
      { date: "2027-03-31", source: "automatic" },
      { date: "2027-03-12", source: "manual", title: "Clôture comptable", href: undefined },
    ]);
    expect(declarationEvents(saved, "2027-02").every(event => event.source === "automatic")).toBe(true);
  });
});
