import { describe, expect, it } from "vitest";
import { parseOverviewPreferences } from "./overview-preferences";

const today = "2026-11-22";
const retiredCards = ["watchlist", "cpc", "recentPayments", "reconciliation"];

describe("dashboard overview preferences", () => {
  it("omits retired cards from the defaults", () => {
    expect(parseOverviewPreferences(undefined, today).cards).toEqual([
      "summary", "revenue", "spending", "receivables", "cash", "payables",
    ]);
  });

  it("drops retired cards and account codes while preserving current selections", () => {
    const preferences = parseOverviewPreferences({
      version: 5, period: "month", cards: ["revenue", ...retiredCards], watchedAccounts: ["7111"],
    }, today);

    expect(preferences).toEqual({ version: 5, period: "month", range: null, cards: ["revenue"] });
    expect(parseOverviewPreferences({ ...preferences, cards: retiredCards }, today).cards).toEqual([]);
  });

  it("adds the supported legacy defaults and retains a saved custom period", () => {
    const range = { start: "2026-10-31", end: "2026-11-02" };
    const preferences = parseOverviewPreferences({
      version: 2, period: "custom", range, cards: retiredCards,
    }, today);

    expect(preferences).toEqual({ version: 5, period: "custom", range, cards: ["summary", "cash"] });
  });
});
