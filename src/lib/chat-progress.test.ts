import { describe, expect, it } from "vitest";
import { createChatStreamDecoder, preserveInterruptedReply, formatTurnNotice, toolOutcome, toolProgressLabel, turnNotice } from "./chat-progress";
describe("business operation progress and terminal notes", () => {
  it("uses business language for progress rather than exposing tool names", () => {
    expect(toolProgressLabel("find_clients")).toBe("Recherche du client…");
    expect(toolProgressLabel("get_financial_summary", { comparison: {} })).toBe("Comparaison des périodes…");
    expect(toolProgressLabel("create_invoice")).toContain("émission");
  });
  it("never describes a prepared payment/email as executed", () => {
    const payment = toolOutcome("prepare_invoice_payment", { action: { status: "pending", payload: { kind: "record_payment" } } });
    const email = toolOutcome("prepare_invoice_email", { action: { status: "pending", payload: { kind: "invoice_email" } } });
    expect(payment.summary).toContain("Aucun paiement enregistré"); expect(email.summary).toContain("Aucun email envoyé");
  });
  it("reports unavailable and missing results rather than inventing success", () => {
    expect(toolOutcome("find_clients", undefined).state).toBe("failed");
    expect(toolOutcome("get_customer_receivables", { status: "unavailable", message: "Paiements indisponibles" })).toMatchObject({ state: "failed", detail: "Paiements indisponibles" });
    expect(toolOutcome("create_client", { statut: "unavailable", erreur: "fetch failed with supabase" }).detail).not.toContain("supabase");
  });
  it("keeps known successful records and requires verification of uncertain actions", () => {
    const notice = turnNotice("model_error", [toolOutcome("create_client", { statut: "client_created", client: { name: "Nova" } }), toolOutcome("create_invoice", { action: { status: "processing", payload: { kind: "invoice_draft", issue_on_create: true } } })]);
    expect(notice.results.join(" ")).toContain("Client Nova enregistré");
    expect(notice.results.join(" ")).toContain("vérifier");
    expect(notice.results.join(" ")).not.toContain("Facture émise");
  });
  it("closes unfinished code fences so a truncation note remains readable", () => {
    const suffix = formatTurnNotice(turnNotice("output_limit"), "```text\nréponse partielle");
    expect(suffix).toMatch(/^\n```\n\n---/); expect(suffix).toContain("limite de longueur");
  });
  it("preserves visible and buffered text after interruption instead of replacing it with an error", () => {
    const text = preserveInterruptedReply("Client créé.\n\nLa facture ", "est émise.", false, [toolOutcome("create_invoice", { action: { status: "completed", payload: { kind: "invoice_draft" }, result: { invoice_id: "invoice", number: "F1", issued: true } } })]);
    expect(text).toContain("Client créé.\n\nLa facture est émise.");
    expect(text).toContain("Facture F1 émise ; PDF disponible");
    expect(text).toContain("connexion a été interrompue");
    expect(preserveInterruptedReply("Texte", " et note existante", true, [])).toBe("Texte et note existante");
  });
  it("escapes client names in persisted status summaries", () => {
    expect(toolOutcome("create_client", { statut: "client_created", client: { name: "[Nova](https://example.com)" } }).summary).toContain("\\[Nova\\]");
  });
});
describe("SSE event decoding", () => {
  it("reads progress, action, notice and completion across arbitrary chunk boundaries", () => {
    const decoder = createChatStreamDecoder();
    expect([...decoder.push('data: {"progress":{"label":"Recherche')]).toEqual([]);
    const events = [...decoder.push(' du client"}}\r\n\r\ndata: {"action":{"id":"a"}}\n\ndata: {"notice":{"code":"output_limit"}}\n\ndata: [DONE]\n\n')];
    expect(events.map(e => e.progress?.label ?? e.action?.id ?? e.notice?.code ?? e.done)).toEqual(["Recherche du client", "a", "output_limit", true]);
  });
  it("handles split CRLF and a final event without a trailing delimiter", () => {
    const decoder = createChatStreamDecoder();
    expect([...decoder.push('data: {"text":"Bonjour"}\r')]).toEqual([]);
    expect([...decoder.push('\n\r\n')]).toEqual([{ text: "Bonjour" }]);
    expect([...decoder.push('data: [DONE]', true)]).toEqual([{ done: true }]);
  });
  it("delivers valid earlier events even if a later frame is malformed", () => {
    const decoder = createChatStreamDecoder(); const received = [];
    expect(() => { for (const event of decoder.push('data: {"text":"Texte conservé"}\n\ndata: broken\n\n')) received.push(event); }).toThrow();
    expect(received).toEqual([{ text: "Texte conservé" }]);
  });
});

it("retains authenticated export links in interruption summaries", () => {
  const link="/api/chat/business-export?kind=transactions&format=xlsx&date_from=2026-09-01&date_to=2026-09-30";
  const outcome=toolOutcome("prepare_business_export",{statut:"export_ready",format:"xlsx",nombre_lignes:12,lien_telechargement:link});
  expect(formatTurnNotice(turnNotice("model_error",[outcome]))).toContain(`[Télécharger le fichier](${link})`);
});
