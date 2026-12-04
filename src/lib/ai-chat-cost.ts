// USD per million tokens, standard/global direct Anthropic API (not Batch).
// Source: https://platform.claude.com/docs/en/about-claude/pricing
export const AI_PRICING_SOURCE = "https://platform.claude.com/docs/en/about-claude/pricing";
export const AI_PRICING_CHECKED = "2026-11-03";
export type TokenUsage = { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number; cache_creation_1h_tokens: number };
export type TokenRates = { input: number; output: number; cache_read: number; cache_write_5m: number; cache_write_1h: number };
export function modelRates(model: string): TokenRates | null {
  // Explicit model families only: an unrecognised future model has no guessed price.
  if (/^claude-sonnet-4-6(?:-\d{8})?$/.test(model)) return { input: 3, output: 15, cache_read: .3, cache_write_5m: 3.75, cache_write_1h: 6 };
  return null;
}
function count(value: unknown) { return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null; }
export function usageTracker() {
  const usage: TokenUsage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cache_creation_1h_tokens: 0 };
  let hasInput = false, hasOutput = false;
  return {
    usage,
    observe(raw: unknown) {
      if (!raw || typeof raw !== "object") return;
      const data = raw as Record<string, unknown>;
      // Usage deltas contain cumulative counters, not increments. Never add them.
      for (const key of ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"] as const) {
        const value = count(data[key]);
        if (value !== null) { usage[key] = value; if (key === "input_tokens") hasInput = true; if (key === "output_tokens") hasOutput = true; }
      }
      const creation = data.cache_creation as Record<string, unknown> | undefined;
      const hour = count(creation?.ephemeral_1h_input_tokens);
      if (hour !== null) usage.cache_creation_1h_tokens = hour;
    },
    status(complete: boolean): "missing" | "partial" | "complete" { return !hasInput && !hasOutput ? "missing" : complete && hasInput && hasOutput ? "complete" : "partial"; },
  };
}
export function estimateTokenCost(usage: TokenUsage, model: string, status: "missing" | "partial" | "complete") {
  const rates = modelRates(model);
  if (!rates || status === "missing" || usage.cache_creation_1h_tokens > usage.cache_creation_input_tokens) return { estimated_cost_usd: null, pricing: rates ? { ...rates, checked_at: AI_PRICING_CHECKED, source: AI_PRICING_SOURCE } : null };
  const cost = (usage.input_tokens * rates.input + usage.output_tokens * rates.output + usage.cache_read_input_tokens * rates.cache_read + (usage.cache_creation_input_tokens - usage.cache_creation_1h_tokens) * rates.cache_write_5m + usage.cache_creation_1h_tokens * rates.cache_write_1h) / 1_000_000;
  return { estimated_cost_usd: Math.round(cost * 1e10) / 1e10, pricing: { ...rates, checked_at: AI_PRICING_CHECKED, source: AI_PRICING_SOURCE } };
}
export function usd(value: number | null | undefined) { return value == null ? "Indisponible" : new Intl.NumberFormat("fr-FR", { style: "currency", currency: "USD", minimumFractionDigits: 5, maximumFractionDigits: 5 }).format(value); }
