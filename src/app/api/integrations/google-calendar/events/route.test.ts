import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ owner: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/google-calendar-deadlines.server", () => ({
  CalendarError: class extends Error { constructor(readonly status: number, message: string) { super(message); } },
  calendarOwner: mocks.owner, readGoogleCalendarEvents: mocks.read,
}));
import { GET } from "./route";
import { CalendarError } from "@/lib/google-calendar-deadlines.server";

beforeEach(() => vi.resetAllMocks());
it("rejects invalid months before querying Google", async () => {
  expect((await GET(new Request("http://localhost/api/integrations/google-calendar/events?month=2026-13"))).status).toBe(400);
  expect(mocks.read).not.toHaveBeenCalled();
});
it("requires the owner and never accepts a different user's identifier", async () => {
  mocks.owner.mockRejectedValue(new CalendarError(403, "Accès refusé"));
  const response = await GET(new Request("http://localhost/api/integrations/google-calendar/events?month=2026-11&userId=other"));
  expect(response.status).toBe(403);
  expect(mocks.read).not.toHaveBeenCalled();
});
it("reads the authenticated owner's month without caching personal events", async () => {
  mocks.owner.mockResolvedValue("owner"); mocks.read.mockResolvedValue({ connected: true, events: [] });
  const response = await GET(new Request("http://localhost/api/integrations/google-calendar/events?month=2026-11&userId=other"));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(mocks.read).toHaveBeenCalledWith("owner", "2026-11");
});

it("accepts year-sized ranges and rejects reversed or unbounded ranges", async () => {
  for (const query of ["month=2026-11&endMonth=2026-10", "month=2026-11&endMonth=2030-01", "month=2026-11&endMonth=bad"]) {
    expect((await GET(new Request(`http://localhost/api/integrations/google-calendar/events?${query}`))).status).toBe(400);
  }
  mocks.owner.mockResolvedValue("owner"); mocks.read.mockResolvedValue({ connected: true, events: [] });
  expect((await GET(new Request("http://localhost/api/integrations/google-calendar/events?month=2026-01&endMonth=2026-12"))).status).toBe(200);
  expect(mocks.read).toHaveBeenCalledWith("owner", "2026-01", "2026-12");
});
