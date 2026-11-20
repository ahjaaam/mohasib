import { expect, it } from "vitest";
import { evaluateInvoiceControls, ocrTotalDifferenceCents } from "./invoice-controls";

it("classifies a single OCR centime as an approvable warning and blocks larger gaps", () => {
  const document = { document_type: "invoice" as const, amount_ht: 100, tva_amount: 20 };
  expect(ocrTotalDifferenceCents({ ...document, amount_ttc: 120 })).toBe(0);
  expect(evaluateInvoiceControls({ ...document, amount_ttc: 120.01 }))
    .toContainEqual(expect.objectContaining({ code: "tva_rounding_review", severity: "warning" }));
  expect(evaluateInvoiceControls({ ...document, amount_ttc: 120.02 }))
    .toContainEqual(expect.objectContaining({ code: "tva_total_mismatch", severity: "critical" }));
  expect(ocrTotalDifferenceCents({ ...document, tva_amount: null, amount_ttc: 120 })).toBeNull();
});
