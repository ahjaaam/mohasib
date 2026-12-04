import { describe, expect, it, vi } from "vitest";
import { createCpcTotals, previousCpcPeriod } from "./cpc";
import { loadCpcReports } from "./cpc.server";

vi.mock("server-only", () => ({}));

describe("Compte de produits et charges", () => {
  it("nets classes 7 and 6, including credit notes and income tax, without counting balance-sheet accounts", () => {
    const totals = createCpcTotals();
    for (const [compte, debit, credit] of [
      ["7111", "0", "1000.14"],
      ["7111", "100.01", "0"],
      ["6144", "210.17", "0"],
      ["6144", "0", "10.22"],
      ["6701", "60.49", "0"],
      ["4455", "0", "200.03"],
    ]) {
      totals.add({ compte, debit, credit, compte_label: null, date_ecriture: "2026-10-03" });
    }
    expect(totals.report()).toMatchObject({
      products: 900.13,
      charges: 260.44,
      net: 639.69,
      accounts: [
        { code: "6144", kind: "charges", amount: 199.95 },
        { code: "6701", kind: "charges", amount: 60.49 },
        { code: "7111", kind: "products", amount: 900.13 },
      ],
    });
  });

  it("compares the same calendar dates, clamping leap day to February 28", () => {
    expect(previousCpcPeriod({ start: "2024-02-01", end: "2024-02-29" }))
      .toEqual({ start: "2023-02-01", end: "2023-02-28" });
  });

  it("keeps period totals separate across ledger pages and queries only validated workspace entries", async () => {
    const entry = (id: string, date_ecriture: string) => ({
      id, date_ecriture, compte: "7111", compte_label: null, debit: "0", credit: "0.01",
    });
    const pages = [
      { data: Array.from({ length: 500 }, (_, index) => entry(String(index), "2025-11-22")), error: null },
      { data: [entry("500", "2026-01-01"), entry("501", "2026-11-22")], error: null },
    ];
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      lte: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      gt: vi.fn().mockReturnThis(),
      then: (resolve: (page: typeof pages[number] | undefined) => void) => resolve(pages.shift()),
    };
    const supabase = { from: vi.fn().mockReturnValue(query) };
    const reports = await loadCpcReports(supabase as never, "company", [
      { start: "2026-01-01", end: "2026-11-22" },
      { start: "2025-01-01", end: "2025-11-22" },
      { start: "2026-11-01", end: "2026-11-22" },
    ], "2025-03-01");
    expect(reports?.map(report => report.net)).toEqual([0.02, 5, 0.01]);
    expect(query.eq).toHaveBeenCalledWith("company_id", "company");
    expect(query.eq).toHaveBeenCalledWith("is_validated", true);
    expect(query.is).toHaveBeenCalledWith("dossier_id", null);
    expect(query.or).toHaveBeenCalledWith("compte.like.6*,compte.like.7*");
    expect(query.gte).toHaveBeenCalledWith("date_ecriture", "2025-03-01");
    expect(query.lte).toHaveBeenCalledWith("date_ecriture", "2026-11-22");
    expect(query.gt).toHaveBeenCalledWith("id", "499");
  });
});
