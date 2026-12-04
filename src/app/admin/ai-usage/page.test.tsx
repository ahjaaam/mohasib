import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ context: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/admin-data", () => ({ adminContext: mocks.context }));
vi.mock("@/lib/admin-date-range", async () => import("../../../lib/admin-date-range"));
vi.mock("@/lib/ai-chat-cost", async () => import("../../../lib/ai-chat-cost"));
vi.mock("@/lib/chat-progress", async () => import("../../../lib/chat-progress"));
vi.mock("@/components/admin/AdminDateRangeFilter", () => ({ AdminDateRangeFilter: () => null }));
import Page from "./page";
beforeEach(() => { vi.stubGlobal("React", React); vi.clearAllMocks(); mocks.context.mockResolvedValue({ admin: { rpc: mocks.rpc } }); });
afterEach(() => vi.unstubAllGlobals());
const report = { totals: { requests: 1, calls: 2, cost: .009, incomplete_requests: 1, average_cost: null, p95_cost: null, failures: 1 }, companies: [], tools: [], recent: [{ request_id: "request", started_at: "2026-11-03T20:00:00Z", calls: 2, cost: .009, complete: false, model_calls: [{ id: "call", model: "claude-sonnet-4-6", status: "failed", usage_status: "partial", input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, estimated_cost_usd: .0045, duration_ms: 1000, pricing: { input: 3, output: 15, checked_at: "2026-11-03" } }] }] };
describe("admin assistant cost report", () => {
  it("authorizes the admin before requesting service-only measurements", async () => {
    mocks.context.mockRejectedValue(new Error("not found"));
    await expect(Page({ searchParams: Promise.resolve({}) })).rejects.toThrow("not found");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("shows incomplete costs honestly, excludes them from projections and supports request pagination", async () => {
    mocks.rpc.mockResolvedValue({ data: report, error: null });
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ range: "month", offset: "30" }) }));
    expect(html).toContain("Mesure incomplète"); expect(html).toContain("sous-estimer"); expect(html).toContain("Indisponible");
    expect(html).toContain("claude-sonnet-4-6"); expect(html).toContain("Précédentes");
    expect(mocks.rpc).toHaveBeenCalledWith("ai_chat_measurement_report", expect.objectContaining({ p_offset: 30, p_company: null }));
  });
  it("does not display a zero cost when the migration or report is unavailable", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: {} });
    const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("migration 136"); expect(html).not.toContain("Coût moyen / demande complète");
  });
});
