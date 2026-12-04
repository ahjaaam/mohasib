import { describe, expect, it } from "vitest";
import { buildTransactionInsights } from "./transaction-insights";

const movement = (id: string, amount: number, type = "expense", category = "Achats", currency = "MAD") => ({ id, amount, type, category, currency });

describe("transaction insights", () => {
  it("keeps currencies separate and excludes internal transfers from cash totals", () => {
    const result = buildTransactionInsights([
      movement("income", 1000, "income", "Ventes"), movement("purchase", 400),
      movement("transfer", 2000, "expense", "Transfert interne"), movement("usd", 9000, "expense", "Achats", "USD"),
    ], "MAD", {});
    expect(result).toMatchObject({ count: 3, incoming: 1000, outgoing: 400, net: 600, transfers: 1 });
    expect(result.categories).toEqual([{ label: "Achats", amount: 400, share: 100 }]);
  });

  it("distinguishes full, partial and missing matches from explicit invoice exceptions", () => {
    const result = buildTransactionInsights([
      movement("full", 100), movement("partial", 100), movement("unmatched", 100),
      { ...movement("fee", 20, "expense", "Banque"), invoice_not_required: true },
      { ...movement("purchase", 100), invoice_not_required: true },
    ], "MAD", { full: { total: 100 }, partial: { total: 40 } });
    expect(result).toMatchObject({ matched: 1, partial: 1, unmatched: 2, verifiedWithoutInvoice: 1 });
  });

  it("groups generic categories, sorts spending and sums money without floating point drift", () => {
    const result = buildTransactionInsights([
      movement("a", 0.1), movement("b", 0.2), movement("c", 2, "expense", "Autre dépense"),
    ], "MAD", {});
    expect(result.outgoing).toBe(2.3);
    expect(result.uncategorized).toBe(1);
    expect(result.categories.map(item => item.label)).toEqual(["À catégoriser", "Achats"]);
    expect(result.categories[1].amount).toBe(0.3);
  });

  it("handles an empty selected period", () => {
    expect(buildTransactionInsights([], "MAD", {})).toMatchObject({
      count: 0, incoming: 0, outgoing: 0, net: 0, matched: 0, categories: [],
    });
  });
});
