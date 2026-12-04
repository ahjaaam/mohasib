import { describe, expect, it } from "vitest";
import { invoiceEvidenceForPeriod, summarizeInvoiceBalances, type InvoiceQueueItem } from "./dashboard-invoice-balances";

describe("summarizeInvoiceBalances", () => {
  it("uses current balances and queue items only for documents dated within the selected period", () => {
    const period = { start: "2026-10-01", end: "2026-10-31" };
    const invoices = [
      { date: "2026-09-30", remaining: 10, dueDate: "2026-10-02", currency: "MAD" },
      { date: "2026-10-01", remaining: 20, dueDate: "2026-11-20", currency: "MAD" },
      { date: "2026-10-31", remaining: 30, dueDate: "2026-12-01", currency: "MAD" },
      { date: "2026-11-01", remaining: 40, dueDate: "2026-11-30", currency: "MAD" },
    ];
    const queue: (InvoiceQueueItem & { date: string })[] = [
      { date: "2026-10-10", amount: 14, status: "draft", currency: "MAD" },
      { date: "2026-11-01", amount: 16, status: "review", currency: "MAD" },
    ];
    const [mad] = summarizeInvoiceBalances(
      invoiceEvidenceForPeriod(invoices, period, item => item.date),
      invoiceEvidenceForPeriod(queue, period, item => item.date),
      "2026-11-22",
    );
    expect(mad).toMatchObject({
      count: 2, amount: 5000, overdueCount: 1,
      queue: { draft: { count: 1, amount: 1400 }, review: { count: 0, amount: 0 } },
    });
  });

  it("uses remaining balances and assigns Monday boundaries across calendar years", () => {
    const [mad] = summarizeInvoiceBalances([
      { remaining: 10.25, dueDate: "2026-12-26", currency: "MAD" },
      { remaining: 20, dueDate: "2026-12-27", currency: "MAD" },
      { remaining: 30, dueDate: "2026-12-28", currency: "MAD" },
      { remaining: 40, dueDate: "2027-01-04", currency: "MAD" },
      { remaining: 50, dueDate: "2027-01-11", currency: "MAD" },
      { remaining: 60, dueDate: null, currency: "MAD" },
      { remaining: 0, dueDate: "2026-12-26", currency: "MAD" },
    ], [], "2026-12-27");

    expect(mad.buckets.map(bucket => bucket.amount)).toEqual([1025, 2000, 3000, 4000, 5000]);
    expect(mad).toMatchObject({ amount: 21025, count: 6, overdueCount: 1, undated: 6000 });
  });

  it("keeps queue amounts out of the payable balance and keeps currencies separate", () => {
    const [eur, mad] = summarizeInvoiceBalances([
      { remaining: 80, dueDate: "2026-11-17", currency: "MAD" },
    ], [
      { amount: 330, status: "approval", currency: "EUR" },
      { amount: 250, status: "review", currency: "MAD" },
    ], "2026-11-16");

    expect(eur).toMatchObject({ amount: 0, count: 0, queue: { approval: { count: 1, amount: 33000 } } });
    expect(mad).toMatchObject({ amount: 8000, count: 1, queue: { review: { count: 1, amount: 25000 } } });
  });

  it("keeps the five due-date buckets available for an empty card", () => {
    const [mad] = summarizeInvoiceBalances([], [], "2026-11-16");
    expect(mad).toMatchObject({ currency: "MAD", amount: 0, count: 0, overdueCount: 0 });
    expect(mad.buckets.map(bucket => bucket.amount)).toEqual([0, 0, 0, 0, 0]);
  });
});
