import { describe, expect, it } from "vitest";
import { reconcileFinancialSources, calculateFinancialTotals, compareFinancialTotals, resolveFinancialPeriods } from "./financial-summary";

const today = "2026-11-03";
describe("financial date ranges", () => {
  it.each([["month", "2026-11-01"], ["year", "2026-01-01"], ["all", null]])("preserves %s through the Casablanca reference date", (period, from) => {
    expect(resolveFinancialPeriods({ period }, today).primary).toEqual({ du: from, au: today, donnees_jusqu_au: today, periode_incomplete: false });
  });
  it("resolves September against August with inclusive calendar endpoints", () => {
    const result = resolveFinancialPeriods({ period: "custom", date_from: "2026-09-01", date_to: "2026-09-30", comparison: { date_from: "2026-08-01", date_to: "2026-08-31" } }, today);
    expect(result.primary).toMatchObject({ du: "2026-09-01", au: "2026-09-30", periode_incomplete: false });
    expect(result.comparison).toMatchObject({ du: "2026-08-01", au: "2026-08-31" });
  });
  it("accepts leap day, a single day and a range crossing years", () => {
    for (const [date_from, date_to] of [["2024-02-29", "2024-02-29"], ["2025-12-15", "2026-01-15"]]) {
      expect(resolveFinancialPeriods({ period: "custom", date_from, date_to }, today).primary.au).toBe(date_to);
    }
  });
  it("keeps the requested end date but caps actual data at today", () => {
    const result = resolveFinancialPeriods({ period: "custom", date_from: "2026-11-01", date_to: "2026-11-30", comparison: { date_from: "2026-10-01", date_to: "2026-10-31" } }, today);
    expect(result.primary).toMatchObject({ au: "2026-11-30", donnees_jusqu_au: today, periode_incomplete: true });
    expect(result.comparison?.periode_incomplete).toBe(false);
  });
  it.each([
    { period: "custom", date_from: "2026-02-29", date_to: "2026-03-01" },
    { period: "custom", date_from: "2026-09-30", date_to: "2026-09-01" },
    { period: "custom", date_from: "2026-09-01" },
    { period: "custom", date_from: null, date_to: "2026-09-30" },
    { period: "custom", date_from: "2026-12-01", date_to: "2026-12-31" },
    { period: "month", date_from: "2026-09-01", date_to: "2026-09-30" },
    { period: "unknown" },
    { period: "month", comparison: {} },
    { period: "month", comparison: null },
    { period: "month", comparison: { date_from: null, date_to: "2026-09-30" } },
  ])("rejects invalid or contradictory dates instead of silently using this month: %j", (input) => {
    expect(() => resolveFinancialPeriods(input, today)).toThrow();
  });
});
describe("server-calculated financial comparison", () => {
  it("uses centimes, expense magnitudes and signed credit-note VAT", () => {
    expect(calculateFinancialTotals([{ type: "income", amount: "0.10" }, { type: "income", amount: "0.20" }, { type: "expense", amount: "-0.10" }], [{ invoice_type: "facture", tax_amount: "12.20", currency: "MAD" }, { invoice_type: "avoir_client", tax_amount: "2.10", currency: "MAD" }])).toEqual({ entrees_enregistrees: 0.3, encaissements_clients_confirmes: 0, sorties_enregistrees: 0.1, flux_net: 0.2, tva_sur_factures_de_la_periode: 10.1 });
  });
  it("calculates positive/negative deltas and flags zero and negative bases", () => {
    const result = compareFinancialTotals({ entrees_enregistrees: 150, encaissements_clients_confirmes: 100, sorties_enregistrees: 80, flux_net: 70, tva_sur_factures_de_la_periode: 10 }, { entrees_enregistrees: 100, encaissements_clients_confirmes: 50, sorties_enregistrees: 100, flux_net: -20, tva_sur_factures_de_la_periode: 0 });
    expect(result.entrees_enregistrees).toMatchObject({ ecart_mad: 50, variation_pourcent: 50 });
    expect(result.sorties_enregistrees).toMatchObject({ ecart_mad: -20, variation_pourcent: -20 });
    expect(result.flux_net).toMatchObject({ ecart_mad: 90, variation_pourcent: null, motif_pourcentage_indisponible: "base_negative" });
    expect(result.tva_sur_factures_de_la_periode).toMatchObject({ ecart_mad: 10, variation_pourcent: null, motif_pourcentage_indisponible: "base_nulle" });
  });
  it("distinguishes genuinely empty data from invalid amounts or mixed currencies", () => {
    expect(calculateFinancialTotals([], []).flux_net).toBe(0);
    expect(() => calculateFinancialTotals([{ type: "income", amount: "invalid" }], [])).toThrow();
    expect(() => calculateFinancialTotals([], [{ tax_amount: 5, invoice_type: "facture", currency: "EUR" }])).toThrow("devises");
  });
});

describe("distinct financial definitions", () => {
  it("keeps cash movements and customer receipts separate, without double counting a linked payment", () => {
    const transactions = [{ id: "bank", type: "income", amount: 100 }];
    const payments = [{ montant: 80, transaction_id: "bank" }, { montant: 30, transaction_id: null }, { montant: 20, transaction_id: "old-bank" }];
    const totals = calculateFinancialTotals(transactions, [], payments);
    expect(totals).toMatchObject({ entrees_enregistrees: 100, encaissements_clients_confirmes: 130, flux_net: 100 });
    expect(reconcileFinancialSources(transactions, payments, totals)).toMatchObject({ ecart_entrees_moins_encaissements_clients: -30, encaissements_clients_lies_a_une_entree_de_la_periode: 80, encaissements_clients_sans_lien_transaction: 30, encaissements_clients_avec_lien_non_present_dans_les_entrees_de_la_periode: 20 });
  });
  it("does not infer a link just because amounts match, or treat an expense as an incoming payment", () => {
    const transactions = [{ id: "income", type: "income", amount: 100 }, { id: "expense", type: "expense", amount: -50 }];
    const payments = [{ montant: 100, transaction_id: null }, { montant: 50, transaction_id: "expense" }];
    const totals = calculateFinancialTotals(transactions, [], payments);
    expect(totals.flux_net).toBe(50);
    expect(reconcileFinancialSources(transactions, payments, totals).encaissements_clients_lies_a_une_entree_de_la_periode).toBe(0);
  });
  it("rejects mixed currency movements instead of silently labeling them MAD", () => {
    expect(() => calculateFinancialTotals([{ type: "income", amount: 100, currency: "EUR" }], [])).toThrow("devises");
  });
});
