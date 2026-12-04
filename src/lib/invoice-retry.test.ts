import { describe, expect, it } from "vitest";
import { explicitlyRequestsAnotherInvoice, isBareInvoiceRetry } from "./invoice-retry";
describe("invoice retry intent fallback", () => {
  it.each(["Réessaie", "Réessaye stp !", "La connexion a coupé, reprends.", "Reprends la création", "Try again please", "Resume the invoice"])('recognizes %s', text => expect(isBareInvoiceRetry(text)).toBe(true));
  it.each(["Réessaie avec un autre client", "Crée une autre facture", "Combien ai-je encaissé ?"])('does not silently resume when details change: %s', text => expect(isBareInvoiceRetry(text)).toBe(false));
  it.each(["Crée une autre facture identique", "Create another invoice", "Crée une deuxième facture pour Atlas"])('permits explicit new copy: %s', text => expect(explicitlyRequestsAnotherInvoice(text)).toBe(true));
  it.each(["Réessaie", "Ne crée pas une nouvelle facture", "Reprends sans créer une autre facture"])('does not authorize a duplicate: %s', text => expect(explicitlyRequestsAnotherInvoice(text)).toBe(false));
});
