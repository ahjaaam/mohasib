import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/components/ManzaInvoicePayment", () => ({ default: () => null }));
vi.mock("@/lib/invoice-booking-client", () => ({ finalizeDraftInvoice: vi.fn() }));
vi.mock("@/lib/invoice-discounts", async () => import("../../lib/invoice-discounts"));
vi.mock("@/lib/invoice-vat-treatment", async () => import("../../lib/invoice-vat-treatment"));
vi.mock("@/lib/chat-workflows", async () => import("../../lib/chat-workflows"));
import WorkflowCard from "./WorkflowCard";
import type { WorkflowAction } from "../../lib/chat-workflows";
const invoice: WorkflowAction = { id: "action", conversation_id: "conversation", dossier_id: null, kind: "invoice_draft", status: "pending", result: null, created_at: "2026-11-02", updated_at: "2026-11-02", expires_at: "2099-01-01", payload: { kind: "invoice_draft", client_id: "client", client_name: "Atlas", client_email: "atlas@example.com", issue_date: "2026-11-02", due_date: "2026-12-02", tax_rate: 20, subtotal: 6000, tax_amount: 1200, total: 7200, items: [{ description: "Conseil", quantity: 3, unit_price: 2000, amount: 6000, tva_rate: 20 }] } };
const email: WorkflowAction = { ...invoice, kind: "payment_reminder", payload: { kind: "payment_reminder", client_id: "client", client_name: "Atlas", recipient: "atlas@example.com", subject: "Rappel", message: "Bonjour Atlas,\nMerci.", tone: "friendly", invoices: [{ id: "invoice", number: "F1", remaining: 500, received: 400, credited: 100, due_date: "2026-10-01" }], total: 500, as_of: "2026-11-02", fingerprint: "evidence", senders: [{ id: "gmail", email: "compta@atlas.ma", available: true }, { id: "mohasib", email: "factures@mohasibai.com", available: true, reply_to: "compta@atlas.ma" }] } };
function render(action: WorkflowAction) { return renderToStaticMarkup(React.createElement(WorkflowCard, { action, onChange: () => {} })); }
beforeEach(() => vi.stubGlobal("React", React));
afterEach(() => vi.unstubAllGlobals());
describe("business workflow cards", () => {
  it("shows per-line VAT and a separate discount without obscuring net HT", () => {
    const html = render({ ...invoice, payload: { ...(invoice.payload as import("../../lib/chat-workflows").InvoicePreview), tax_rate: 18, subtotal: 2500, tax_amount: 405, total: 2655, discount_type: "remise_commerciale", discount_mode: "percent", discount_value: 10, discount_amount: 250, items: [{ description: "Conseil", quantity: 2, unit_price: 1000, amount: 2000, tva_rate: 20 }, { description: "Autre service", quantity: 1, unit_price: 500, amount: 500, tva_rate: 10 }] } });
    expect(html).toContain("TVA par ligne");
    expect(html).toContain("TVA 10 %");
    expect(html).toContain("Remise commerciale");
    expect(html).toContain("Net HT");
    expect(html).not.toContain("TVA : 18");
  });
  it("shows the issued PDF with download and email actions, without asking to save again", () => {
    const html = render({ ...invoice, status: "completed", result: { invoice_id: "invoice-id", number: "FAC-2026-0042", issued: true, href: "/factures/invoice-id" } });
    expect(html).toContain('<iframe');
    expect(html).toContain('/api/invoices/invoice-id/pdf?preview=1');
    expect(html).toContain("Télécharger le PDF");
    expect(html).toContain("Préparer l’email");
    expect(html).toContain("Émise");
    expect(html).not.toContain("Enregistrer le brouillon");
    expect(html).not.toContain("Émettre et comptabiliser");
    expect(html).not.toContain("brouillon enregistré");
  });
  it("reviews an issued correction as a credit and shows its final PDF only after confirmation", () => {
    const action: WorkflowAction = { ...invoice, kind: "invoice_correction", payload: { kind: "invoice_correction", mode: "credit_note", invoice_id: "original", invoice_number: "F1", client_id: "client", client_name: "Atlas", source_updated_at: "v1", source_status: "sent", reason: "Erreur de facturation", issue_date: "2026-11-03", due_date: null, vat_treatment: null, original_total: 7200, corrected_total: 4800, corrected_items: [{ description: "Conseil", quantity: 2, unit_price: 2000, amount: 4000, tva_rate: 20 }], items: [{ description: "Correction", quantity: 1, unit_price: 2000, amount: 2000, tva_rate: 20 }], subtotal: 2000, tax_rate: 20, tax_amount: 400, total: 2400, received: 7200, credited_before: 0, remaining_before: 0, remaining_after: 0, excess_payment: 2400 } };
    const html = render(action);
    expect(html).toContain("Confirmer et émettre l’avoir"); expect(html).toContain("Aucun avoir émis avant votre confirmation");
    expect(html).toContain("Trop-perçu à traiter séparément"); expect(html).toContain("Aucun remboursement effectué");
    expect(html).not.toContain("<iframe");
    const done = render({ ...action, status: "completed", result: { invoice_id: "credit", number: "AV-2026-0001", issued: true, remaining_after: 0, excess_payment: 2400 } });
    expect(done).toContain("/api/invoices/credit/pdf?preview=1"); expect(done).toContain("Télécharger l’avoir"); expect(done).not.toContain("Confirmer et émettre l’avoir");
  });
  it("requires confirmation of a credit-aware payment allocation before recording", () => {
    const action: WorkflowAction = { ...invoice, kind: "record_payment", payload: { kind: "record_payment", invoice_id: "invoice", invoice_number: "F1", client_id: "client", client_name: "Atlas", amount: 800, payment_date: "2026-11-03", payment_method: "Virement", reference: null, notes: null, invoice_total: 1000, received_before: 100, credited: 100, remaining_before: 800, remaining_after: 0 } };
    const html = render(action);
    expect(html).toContain("Règlement à confirmer");
    expect(html).toContain("Confirmer l’enregistrement");
    expect(html).toContain("Aucun paiement enregistré avant votre confirmation");
    expect(html).toContain("800,00 MAD");
    expect(html).not.toContain("Envoyer depuis");
    const completed = render({ ...action, status: "completed", result: { payment_id: "payment", remaining_after: 0 } });
    expect(completed).toContain("Règlement enregistré");
    expect(completed).toContain("0,00 MAD");
    expect(completed).not.toContain("Confirmer l’enregistrement");
  });
  it("shows calculated invoice lines, due date and an explicit save button", () => {
    const html = render(invoice);
    expect(html).toContain("Conseil"); expect(html).toContain("3 ×"); expect(html).toContain("2026-12-02");
    expect(html).toContain("7.200,00 MAD"); expect(html).toContain("Enregistrer le brouillon"); expect(html).not.toContain("Envoyer depuis");
  });
  it("shows the email without repeating its invoice breakdown above the draft", () => {
    const html = render(email);
    expect(html).toContain("atlas@example.com"); expect(html).toContain("Bonjour Atlas");
    expect(html).not.toContain("F1"); expect(html).not.toContain("Total à relancer");
    expect(html).not.toContain("<h3>Relance à vérifier</h3>"); expect(html).not.toContain("Soldes vérifiés");
    expect(html).not.toContain("Actualiser les adresses");
    expect(html).not.toContain(">Annuler</button>");
    expect(html.indexOf("Modifier</button>")).toBeGreaterThan(html.indexOf("<strong>Objet :</strong>"));
    expect(html.indexOf("Modifier</button>")).toBeLessThan(html.indexOf("Bonjour Atlas"));
    expect(html).toContain("Envoyer depuis compta@atlas.ma"); expect(html).toContain("Envoyer depuis Mohasib"); expect(html).toContain("Aucun email envoyé");
  });
  it("displays the full email card before connection, with a connect-later action", () => {
    if (email.payload.kind === "invoice_draft" || email.payload.kind === "record_payment" || email.payload.kind === "invoice_correction") throw new Error("Email fixture expected");
    const html = render({ ...email, payload: { ...email.payload, senders: [] } });
    expect(html).toContain("Bonjour Atlas"); expect(html).toContain("atlas@example.com");
    expect(html).toContain("Connecter mon adresse pour envoyer");
    expect(html).toContain('href="/integrations-connectees" target="_blank" rel="noopener noreferrer"');
    expect(html).toContain("Envoyer depuis Mohasib"); expect(html).toContain("Modifier");
  });
  it("keeps Mohasib available when connected-mailbox discovery fails and avoids the misleading refresh message", () => {
    if (email.payload.kind === "invoice_draft" || email.payload.kind === "record_payment" || email.payload.kind === "invoice_correction") throw new Error("Email fixture expected");
    const html = render({ ...email, payload: { ...email.payload, senders_unavailable: true, senders: [{ id: "mohasib", email: "factures@mohasibai.com", available: true, reply_to: "contact@atlas.ma" }] } });
    expect(html).not.toContain("Depuis factures@mohasibai.com · Réponses à contact@atlas.ma");
    expect(html).not.toContain("Les adresses d’envoi doivent être actualisées.");
    expect(html).not.toMatch(/disabled=""[^>]*>Envoyer depuis Mohasib/);
  });
  it("does not silently disable a configured sender when the recipient is missing", () => {
    if (email.payload.kind === "invoice_draft" || email.payload.kind === "record_payment" || email.payload.kind === "invoice_correction") throw new Error("Email fixture expected");
    const html = render({ ...email, payload: { ...email.payload, recipient: "" } });
    expect(html).not.toContain("L’adresse email du destinataire est manquante");
    expect(html).not.toMatch(/disabled=""[^>]*>Envoyer depuis Mohasib/);
    expect(html).not.toMatch(/disabled=""[^>]*>Envoyer depuis compta@atlas.ma/);
  });
  it("offers connection guidance when no sending mailbox is authorized", () => {
    if (email.payload.kind === "invoice_draft" || email.payload.kind === "record_payment" || email.payload.kind === "invoice_correction") throw new Error("Email fixture expected");
    const html = render({ ...email, payload: { ...email.payload, senders: [{ id: "gmail", email: "compta@atlas.ma", available: false, reason: "Reconnectez cette adresse", connect_url: "/api/oauth/gmail/connect?send=1" }, { id: "mohasib", email: "factures@mohasibai.com", available: true, reply_to: "compta@atlas.ma" }] } });
    expect(html).toContain("Autoriser l’envoi"); expect(html).toContain('href="/api/oauth/gmail/connect?send=1"');
    expect(html).toMatch(/disabled=""[^>]*>Envoyer depuis compta@atlas.ma/);
    expect(html).not.toContain("Réponses à compta@atlas.ma");
  });
  it("keeps old email drafts visible and editable after their legacy expiry date", () => {
    const html = render({ ...email, expires_at: "2000-01-01" });
    expect(html).not.toContain("Brouillon"); expect(html).not.toContain("Expiré");
    expect(html).toContain("Bonjour Atlas"); expect(html).toContain("Modifier");
    expect(html).toContain("Envoyer depuis Mohasib");
  });
  it("does not offer confirmation for an expired or replaced preview", () => {
    expect(render({ ...invoice, expires_at: "2000-01-01" })).not.toContain("Enregistrer le brouillon");
    const html = render({ ...invoice, status: "cancelled" });
    expect(html).toContain("remplacé ou annulé"); expect(html).not.toContain("Conseil"); expect(html).not.toContain("Enregistrer le brouillon");
  });
  it("offers invoice recovery for a processing creation without an email retry", () => {
    if (invoice.payload.kind !== "invoice_draft") throw new Error("Invoice expected");
    const html = render({ ...invoice, status: "processing", payload: { ...invoice.payload, issue_on_create: true } });
    expect(html).toContain("Reprendre la création");
    expect(html).not.toContain("second envoi");
    expect(html).not.toContain("Envoyer depuis");
  });
  it("offers status verification instead of another send for an uncertain delivery", () => {
    const html = render({ ...email, status: "processing" });
    expect(html).toContain("Vérifier le statut"); expect(html).not.toContain("Envoyer depuis");
  });
  it("shows a provider receipt without asserting inbox delivery", () => {
    const html = render({ ...email, status: "completed", result: { email_id: "email-123", recipient: "atlas@example.com", completed_at: "2026-11-02T12:00:00Z" } });
    expect(html).toContain("Envoi accepté par le prestataire"); expect(html).toContain("email-123"); expect(html).not.toContain("Envoyer depuis");
  });
});
