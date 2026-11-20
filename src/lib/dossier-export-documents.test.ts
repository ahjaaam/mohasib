import { expect, it } from "vitest";
import { DOSSIER_EXPORT_DOCUMENTS } from "./dossier-export-documents";

it("offers the journals, ledger, balance and deadlines without estimated fiscal recaps", () => {
  expect(DOSSIER_EXPORT_DOCUMENTS.map(document => document.id)).toEqual([
    "sales-xlsx", "sales-pdf", "purchases-xlsx", "ledger-xlsx", "balance-xlsx", "payment-deadlines-xlsx",
  ]);
});
