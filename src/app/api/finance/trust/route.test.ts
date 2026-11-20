import { beforeEach, expect, it, vi } from "vitest";
import company from "../../../../lib/finance/fixtures/three-month-company.json";

const mocks = vi.hoisted(() => ({ user: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mocks.user }, rpc: mocks.rpc }),
}));

import { GET } from "./route";

const scope = "00000000-0000-4000-8000-000000000001";
const request = (query: string) => new Request(`https://mohasib.example/api/finance/trust?company=${scope}&${query}`);
const period = "from=2026-01-01&until=2026-04-01";

beforeEach(() => {
  mocks.user.mockReset().mockResolvedValue({ data: { user: { id: "owner" } } });
  mocks.rpc.mockReset().mockResolvedValue({ data: company, error: null });
});

it("returns only the requested metric and its exact contributions", async () => {
  const response = await GET(request(`${period}&metric=ledgerRevenue`));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    amountMad: "1690.00", rowCount: 3, asOf: company.asOf,
    lines: [expect.objectContaining({ id: "A.2", cents: "140000" }),
      expect.objectContaining({ id: "B.2", cents: "49000" }), expect.objectContaining({ id: "CN.1", cents: "-20000" })],
  });
  expect(mocks.rpc).toHaveBeenCalledWith("finance_trust_evidence", {
    p_company: scope, p_dossier: null, p_from: "2026-01-01", p_until: "2026-04-01",
  });
});

it("distinguishes missing authorization, invalid periods and an unavailable snapshot", async () => {
  mocks.user.mockResolvedValueOnce({ data: { user: null } });
  expect((await GET(request(period))).status).toBe(401);
  expect((await GET(request("from=2026-02-29&until=2026-04-01"))).status).toBe(400);
  expect((await GET(request(`${period}&metric=constructor`))).status).toBe(400);
  expect(mocks.rpc).not.toHaveBeenCalled();

  mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
  expect((await GET(request(period))).status).toBe(404);
  mocks.rpc.mockResolvedValueOnce({ data: { error: "scope_too_large" }, error: null });
  expect((await GET(request(period))).status).toBe(503);
});
