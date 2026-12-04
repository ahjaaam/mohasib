import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("bank payment matching safety", () => {
  it("keeps the suggestion endpoint read-only", () => {
    const source = readFileSync(
      new URL("../app/api/payment-allocations/auto-match/route.ts", import.meta.url),
      "utf8",
    );

    expect(source).not.toContain("confirm_payment_allocations");
    expect(source).not.toContain('p_match_method: "automatic_exact"');
    expect(source).not.toMatch(/\.update\(\{\s*workflow_status:\s*["']matched["']/);
  });

  it("confirms allocations only through the explicitly manual endpoint", () => {
    const source = readFileSync(
      new URL("../app/api/payment-allocations/route.ts", import.meta.url),
      "utf8",
    );

    expect(source).toContain('p_match_method: "manual"');
  });
});
