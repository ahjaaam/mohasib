import { describe, expect, it } from "vitest";
import company from "./fixtures/three-month-company.json";
import expected from "./fixtures/three-month-expected.json";
import { calculateFinanceReport, type FinanceEvidence } from "./report";
import { journalBalanceRows, journalTotalsForExport } from "./journal";
import { allocateCentimes, centimesNumber, formatCentimes, toCentimes, vatByRateBucket } from "./money";
import { addFinancialDays, businessDate, financialWeek, inFinancialPeriod, isFinancialDate } from "./period";

const fixture = company as FinanceEvidence;

describe("independent three-month company oracle", () => {
  it("computes all canonical report totals and identifies the invoice and ledger line that disagree", () => {
    const report = calculateFinanceReport(fixture);
    expect(report.totals).toEqual(expected.totals);
    expect(report.discrepancies).toEqual(expected.discrepancies);
    expect(report.excludedForeignInvoices).toBe(1);
    expect(report.traces.receivables.find(row => row.id === "A")?.evidenceIds).toEqual(["pA", "CN"]);
    expect(report.traces.cashBalance.map(row => row.id)).toEqual(["ST", "M3", "M4"]);
    for (const key of Object.keys(report.totals) as (keyof typeof report.totals)[]) {
      expect(report.traces[key].reduce((sum, row) => sum + BigInt(row.cents), BigInt(0)))
        .toBe(toCentimes(report.totals[key]));
    }
  });

  it("ties journal exports to the oracle and calculates VAT per rate bucket", () => {
    const ledger = fixture.ledger.map(row => ({ ...row, compte: row.account }));
    expect(journalTotalsForExport(ledger)).toEqual(expected.journalExport);
    expect(journalBalanceRows(ledger).find(row => row[0] === "7111")).toEqual(["7111", 200, 1890, -1690]);
    const results = vatByRateBucket(expected.janRateBuckets.map(bucket => ({
      base: toCentimes(bucket.base), rateBasisPoints: BigInt(bucket.basisPoints),
    })));
    expect(results.map(row => formatCentimes(row.vat))).toEqual(["200.00", "30.00", "0.00"]);
  });

  it("identifies the original entry when all postings use the wrong revenue class", () => {
    const ledger = fixture.ledger.map(line => line.id === "A.2" ? { ...line, account: "7131" } : line);
    const mismatch = calculateFinanceReport({ ...fixture, ledger }).discrepancies.find(item => item.id === "A");
    expect(mismatch).toMatchObject({ recorded: "0.00", delta: "-1400.00", lineIds: ["A.1","A.2","A.3"] });
  });

  it("keeps deleted-document ledger evidence visible and ignores out-of-period payments", () => {
    const report = calculateFinanceReport({ ...fixture, invoices: fixture.invoices.filter(doc => doc.id !== "B") });
    expect(report.discrepancies.find(item => item.id === "invoice:B")).toMatchObject({ recorded: "490.00", lineIds: ["B.2"] });
    expect(report.totals.customerCash).toBe("600.00");
    expect(report.totals.receivables).toBe("790.00");
  });
});

it("preserves allocatable cents and never exceeds each cap for every small input combination", () => {
  for (let cents = 0; cents <= 25; cents++) {
    for (let first = 0; first <= 12; first++) {
      for (let second = 0; second <= 12; second++) {
        const { allocations, unallocated } = allocateCentimes(BigInt(cents), [BigInt(first), BigInt(second)]);
        expect(allocations.map(Number)).toEqual([Math.min(cents, first), Math.min(Math.max(cents - first, 0), second)]);
        expect(Number(allocations[0] + allocations[1] + unallocated)).toBe(cents);
      }
    }
  }
});

it("rounds symmetric decimal half ties to the nearest centime over a range", () => {
  for (let cents = 0; cents < 500; cents++) {
    const tie = `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}5`;
    expect(toCentimes(tie)).toBe(BigInt(cents + 1));
    expect(toCentimes(`-${tie}`)).toBe(BigInt(-cents - 1));
  }
  expect(toCentimes("1e-7")).toBe(BigInt(0));
  expect(() => toCentimes(Infinity)).toThrow();
  expect(() => centimesNumber(BigInt(Number.MAX_SAFE_INTEGER))).toThrow();
});

it("uses Casablanca month ends and a Monday-first half-open week", () => {
  expect(businessDate(new Date("2026-03-31T23:30:00Z"))).toBe("2026-04-01");
  expect(businessDate(new Date("2026-02-28T23:30:00Z"))).toBe("2026-02-28");
  expect(addFinancialDays("2024-02-29", 1)).toBe("2024-03-01");
  expect(isFinancialDate("2026-02-29")).toBe(false);
  const week = financialWeek("2026-03-29");
  expect(week).toEqual({ from: "2026-03-23", until: "2026-03-30" });
  expect(inFinancialPeriod("2026-03-30", week)).toBe(false);
});
