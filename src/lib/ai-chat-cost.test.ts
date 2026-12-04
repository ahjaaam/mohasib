import { describe, expect, it } from "vitest";
import { estimateTokenCost, modelRates, usageTracker } from "./ai-chat-cost";
describe("assistant token billing estimates", () => {
  it("prices actual input and output tokens, not the response token limit", () => {
    const tracker = usageTracker(); tracker.observe({ input_tokens: 10000, output_tokens: 400 });
    expect(estimateTokenCost(tracker.usage, "claude-sonnet-4-6", tracker.status(true)).estimated_cost_usd).toBe(.036);
  });
  it("overwrites cumulative streaming counters so final usage is not counted twice", () => {
    const tracker = usageTracker();
    tracker.observe({ input_tokens: 10000, output_tokens: 1 }); tracker.observe({ output_tokens: 100 }); tracker.observe({ output_tokens: 400 });
    tracker.observe({ input_tokens: 10000, output_tokens: 400 });
    expect(tracker.usage.output_tokens).toBe(400);
    expect(estimateTokenCost(tracker.usage, "claude-sonnet-4-6", tracker.status(true)).estimated_cost_usd).toBe(.036);
  });
  it("charges cached reads and 5m/1h writes separately without double-counting input", () => {
    const tracker = usageTracker(); tracker.observe({ input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 2000, cache_creation_input_tokens: 3000, cache_creation: { ephemeral_1h_input_tokens: 1000 } });
    expect(estimateTokenCost(tracker.usage, "claude-sonnet-4-6", tracker.status(true)).estimated_cost_usd).toBe(.0201);
  });
  it("marks interrupted usage as partial, absent usage as missing and unknown model prices as unavailable", () => {
    const tracker = usageTracker();
    expect(tracker.status(true)).toBe("missing");
    expect(estimateTokenCost(tracker.usage, "claude-sonnet-4-6", tracker.status(true)).estimated_cost_usd).toBeNull();
    tracker.observe({ input_tokens: 1000 });
    expect(tracker.status(false)).toBe("partial");
    expect(estimateTokenCost(tracker.usage, "claude-sonnet-4-6", tracker.status(false)).estimated_cost_usd).toBe(.003);
    expect(estimateTokenCost(tracker.usage, "custom-model", tracker.status(true)).estimated_cost_usd).toBeNull();
    expect(modelRates("claude-sonnet-4-7")).toBeNull();
  });
  it("retains the immutable pricing snapshot alongside the estimate", () => {
    const tracker = usageTracker(); tracker.observe({ input_tokens: 10, output_tokens: 10 });
    expect(estimateTokenCost(tracker.usage, "claude-sonnet-4-6", tracker.status(true)).pricing).toMatchObject({ input: 3, output: 15, checked_at: "2026-11-03" });
  });
});
