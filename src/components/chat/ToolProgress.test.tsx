import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ToolProgress from "./ToolProgress";
beforeEach(() => vi.stubGlobal("React", React));
afterEach(() => vi.unstubAllGlobals());
describe("business progress indicator", () => {
  it("announces progress without showing internal tool names or adding buttons", () => {
    const html = renderToStaticMarkup(React.createElement(ToolProgress, { progress: { id: "1", tool: "find_clients", state: "running", label: "Recherche du client…" } }));
    expect(html).toContain('role="status"'); expect(html).toContain('aria-live="polite"');
    expect(html).toContain("Recherche du client…"); expect(html).not.toContain("find_clients"); expect(html).not.toContain("<button");
  });
  it("shows an actionable business error rather than a perpetual spinner", () => {
    const html = renderToStaticMarkup(React.createElement(ToolProgress, { progress: { id: "1", tool: "create_invoice", state: "failed", label: "Étape non terminée", detail: "La période est verrouillée." } }));
    expect(html).toContain("La période est verrouillée."); expect(html).not.toContain("create_invoice");
  });
});
