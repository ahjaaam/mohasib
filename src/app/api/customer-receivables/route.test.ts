import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ getCustomerReceivables: vi.fn() }));
vi.mock("@/lib/customer-receivables.server", () => mocks);
import { GET } from "./route";

describe("customer receivables API", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["ok", 200], ["empty", 200], ["forbidden", 403], ["unavailable", 503],
  ])("returns %s without caching financial data", async (status, expected) => {
    mocks.getCustomerReceivables.mockResolvedValue({ status, message: "Example" });
    const response = await GET(new NextRequest("https://app.mohasibai.com/api/customer-receivables?dossier_id=dossier-1"));
    expect(response.status).toBe(expected);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.getCustomerReceivables).toHaveBeenCalledWith("dossier-1");
    expect(await response.json()).toMatchObject({ status });
  });

  it("does not misrepresent a current balance as a historical snapshot", async () => {
    const response = await GET(new NextRequest("https://app.mohasibai.com/api/customer-receivables?as_of=2026-09-30"));
    expect(response.status).toBe(400);
    expect(mocks.getCustomerReceivables).not.toHaveBeenCalled();
  });
});
