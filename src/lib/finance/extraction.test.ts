import { expect, it } from "vitest";
import { extractedTotalsDifference, reviewPurchaseEvidence } from "./extraction";

const corrected = { amount_ht: "100.00", tva_amount: "20.00", discount_amount: "2.00", amount_ttc: "118.00", date: "2026-02-28" };

it("requires a reason for a one-cent extraction correction under the default tolerance", () => {
  const raw = { ...corrected, amount_ttc: "118.01" };
  expect(extractedTotalsDifference(raw)).toBe(BigInt(1));
  expect(reviewPurchaseEvidence(raw, corrected, "2026-03-01", 1, "").overrideRequired).toBe(true);
  expect(reviewPurchaseEvidence(raw, corrected, "2026-03-01", 0, "").error).toContain("au-delà");
  expect(reviewPurchaseEvidence(raw, corrected, "2026-03-01", 1, "Total vérifié sur facture")).toBeNull();
});

it("rejects any unresolved totals, invalid date or future date even with approval", () => {
  for (const change of [{ amount_ttc: "118.01" }, { date: "2026-02-29" }, { date: "2026-03-02" }, { date: null }]) {
    expect(reviewPurchaseEvidence(corrected, { ...corrected, ...change }, "2026-03-01", 1, "Vérifié sur la pièce"))
      .toMatchObject({ overrideRequired: false });
  }
  expect(reviewPurchaseEvidence({ ...corrected, date: null }, corrected, "2026-03-01", 1, null))
    .toMatchObject({ overrideRequired: true });
});
