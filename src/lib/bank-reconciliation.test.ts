import { describe, expect, it } from "vitest";
import { isValidatedBankEntry, reconcileBankMonth, summarizeBankReconciliationPeriods, type ReconciliationMovement } from "./bank-reconciliation";

function movement(id: string, transactionId: string | null, cents: number, currency = "MAD"): ReconciliationMovement {
  return { id, transactionId, date: "2026-10-15", description: id, currency, cents };
}

describe("isValidatedBankEntry", () => {
  it("counts saved entries from completed bookings and excludes rows still awaiting posting", () => {
    expect(isValidatedBankEntry(false, "posted")).toBe(true);
    expect(isValidatedBankEntry(false, "reviewed")).toBe(false);
    expect(isValidatedBankEntry(false, "imported")).toBe(false);
    expect(isValidatedBankEntry(true)).toBe(true);
    expect(isValidatedBankEntry(null)).toBe(false);
  });
});

describe("reconcileBankMonth", () => {
  it("uses the actual validated ledger amount and exposes missing entries even when differences offset", () => {
    const [result] = reconcileBankMonth([
      movement("deposit", "one", 15000),
      movement("withdrawal", "two", -10000),
      movement("unposted credit", "three", 4000),
      movement("unposted debit", "four", -4000),
    ], [
      movement("debit bank", "one", 15000),
      movement("credit bank", "two", -10000),
    ]);

    expect(result).toMatchObject({ imported: 5000, validated: 5000, difference: 0, toReview: 2 });
    expect(result.rows.filter(row => row.status === "unposted")).toHaveLength(2);
  });

  it("keeps different currencies and independently booked rows separate", () => {
    const [eur, mad] = reconcileBankMonth([
      movement("import", "one", -5000, "EUR"),
    ], [
      movement("linked entry", "one", -4999, "EUR"),
      movement("unlinked entry", null, -5000, "MAD"),
    ]);

    expect(eur).toMatchObject({ currency: "EUR", difference: -1, toReview: 1, rows: [{ status: "amount" }] });
    expect(mad).toMatchObject({ currency: "MAD", importCount: 0, validated: -5000, rows: [{ status: "ledger-only" }] });
  });

  it("does not credit the same entry to multiple historical statement lines", () => {
    const [result] = reconcileBankMonth([
      movement("historical line A", "one", 100),
      movement("historical line B", "one", 100),
    ], [
      movement("bank entry", "one", 100),
    ]);

    expect(result).toMatchObject({ imported: 200, validated: 100, toReview: 3 });
    expect(result.rows.filter(row => row.status === "ambiguous")).toHaveLength(2);
  });
});

describe("summarizeBankReconciliationPeriods", () => {
  it("includes older unresolved movements in the dashboard backlog", () => {
    const oldMovement = { ...movement("older statement line", "old", 1_000), date: "2024-12-15" };
    const recentMovement = movement("recent statement line", "recent", 2_000);
    const [backlog, currentPeriod] = summarizeBankReconciliationPeriods(
      [oldMovement, recentMovement], [recentMovement], [{ start: null }, { start: "2026-01-01" }],
    );

    expect(backlog.currencies[0].toReview).toBe(1);
    expect(currentPeriod.currencies[0].toReview).toBe(0);
  });

  it("builds distinct Accueil totals and keeps reconciliation within each month", () => {
    const imports = [
      { ...movement("January", "jan", 1000), date: "2026-01-15" },
      { ...movement("June", "jun", 2000), date: "2026-06-15" },
      movement("October", "oct", 4000),
      { ...movement("November", "nov", 8000), date: "2026-11-05" },
    ];
    const ledger = [
      { ...movement("November entry for October", "oct", 4000), date: "2026-11-01" },
      { ...movement("November entry", "nov", 8000), date: "2026-11-05" },
    ];
    const views = summarizeBankReconciliationPeriods(imports, ledger, [
      { start: "2026-01-01" },
      { start: "2026-11-01" },
      { start: "2026-10-01" },
      { start: "2026-06-01" },
    ]);

    expect(views.map(view => view.currencies[0])).toMatchObject([
      { imported: 15000, validated: 12000, difference: 3000, toReview: 4 },
      { imported: 8000, validated: 12000, difference: -4000, toReview: 1 },
      { imported: 12000, validated: 12000, difference: 0, toReview: 2 },
      { imported: 14000, validated: 12000, difference: 2000, toReview: 3 },
    ]);
    expect(views.map(view => view.latestMonth)).toEqual(Array(4).fill("2026-11"));
  });
});
