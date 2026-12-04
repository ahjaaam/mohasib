import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AssistantMessage from "./AssistantMessage";

function render(content: string) {
  return renderToStaticMarkup(React.createElement(AssistantMessage, { content }));
}

describe("assistant answer presentation", () => {
  // The application uses Next's JSX transform; Vitest's standalone transform
  // uses the classic runtime in this repository.
  beforeEach(() => vi.stubGlobal("React", React));
  afterEach(() => vi.unstubAllGlobals());

  it("renders headings, important amounts, client groups and ordered steps", () => {
    const html = render("## Situation globale\n\n**8 799,20 MAD** restent à encaisser.\n\n### ADIDAS LLC\n\n- FAC-2026-0001 : 825,60 MAD\n- FAC-2026-0011 : 280,00 MAD\n\n## À faire\n\n1. Vérifier les paiements.\n2. Préparer une relance.");
    expect(html).toContain("<h2>Situation globale</h2>");
    expect(html).toContain("<strong>8 799,20 MAD</strong>");
    expect(html).toContain("<h3>ADIDAS LLC</h3>");
    expect(html).toContain("<ul>");
    expect(html).toContain("<ol>");
    expect(html.match(/<li>/g)).toHaveLength(4);
  });

  it("renders tables in a keyboard-accessible scroll region", () => {
    const html = render("| Client | Solde |\n| --- | ---: |\n| Atlas | 5 000 MAD |");
    expect(html).toContain('role="region"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("<table>");
    expect(html).toContain("<th>Client</th>");
    expect(html).toContain("5 000 MAD");
  });

  it("keeps existing plain text and lists readable without changing the figures", () => {
    const html = render("Situation globale\n\nVous avez 8 799,20 MAD à encaisser.\n\n- Facture A : 825,60 MAD\n- Facture B : 280,00 MAD");
    expect(html).toContain("<p>Situation globale</p>");
    expect(html).toContain("8 799,20 MAD");
    expect(html).toContain("<ul>");
  });

  it("opens external references safely and preserves internal invoice navigation", () => {
    const html = render("[Voir la facture](/factures/invoice-1) et [Source](https://example.com/reference)");
    expect(html).toContain('href="/factures/invoice-1"');
    expect(html).toContain('href="https://example.com/reference" target="_blank" rel="noopener noreferrer"');
  });

  it("does not execute HTML or permit executable and protocol-relative links", () => {
    const html = render('<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)">\n\n[Run](javascript:alert%281%29) [Data](data:text/html,test) [External](//example.com)');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('href="data:');
    expect(html).not.toContain('href="//');
  });

  it("does not load remote images contained in generated markdown", () => {
    const html = render("![Description du document](https://example.com/tracker.png)");
    expect(html).toContain("Description du document");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("tracker.png");
  });

  it("handles an incomplete streaming paragraph and later completes its formatting", () => {
    expect(render("## Situation\n\n**8 799,")).toContain("8 799,");
    expect(render("## Situation\n\n**8 799,20 MAD**")).toContain("<strong>8 799,20 MAD</strong>");
  });
});
