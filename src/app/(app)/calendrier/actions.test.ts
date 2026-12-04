import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../../../lib/treasury-access.server", () => ({ getTreasuryAccess: vi.fn() }));
vi.mock("../../../lib/google-calendar-deadlines.server", () => ({ calendarStatus: vi.fn(), syncCalendar: vi.fn() }));
import { getTreasuryAccess } from "../../../lib/treasury-access.server";
import { calendarStatus, syncCalendar } from "../../../lib/google-calendar-deadlines.server";
import { addCalendarEvent, removeCalendarEvent } from "./actions";

const input = { id: "0a12ab12-1234-4123-8123-123456789012", title: "Réunion", description: "", date: "2026-11-18", startTime: null, endTime: null };
beforeEach(() => vi.resetAllMocks());

it("denies anonymous and read-only writes before touching the database", async () => {
  vi.mocked(getTreasuryAccess).mockResolvedValue({ kind: "anonymous" });
  expect(await addCalendarEvent(input)).toHaveProperty("error");
  const from = vi.fn();
  vi.mocked(getTreasuryAccess).mockResolvedValue({ kind: "allowed", canWrite: false, db: { from } } as never);
  expect(await addCalendarEvent(input)).toHaveProperty("error");
  expect(await removeCalendarEvent(input.id)).toHaveProperty("error");
  expect(from).not.toHaveBeenCalled();
});

it("uses the authenticated company and saves locally even when Google is unavailable", async () => {
  const insert = vi.fn().mockResolvedValue({ error: null });
  vi.mocked(getTreasuryAccess).mockResolvedValue({ kind: "allowed", canWrite: true, companyId: "company", ownerId: "owner", userId: "member", db: { from: () => ({ insert }) } } as never);
  vi.mocked(calendarStatus).mockResolvedValue({ connected: true } as never);
  vi.mocked(syncCalendar).mockRejectedValue(new Error("Google unavailable"));
  expect(await addCalendarEvent({ ...input, company_id: "other" } as typeof input)).toHaveProperty("warning");
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ company_id: "company", owner_id: "owner", created_by: "member" }));
  expect(syncCalendar).toHaveBeenCalledWith("owner");
});

it("scopes soft deletion to the active company and skips Google for a missing event", async () => {
  const query = { eq: vi.fn(), is: vi.fn(), select: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) };
  query.eq.mockReturnValue(query); query.is.mockReturnValue(query); query.select.mockReturnValue(query);
  const update = vi.fn().mockReturnValue(query);
  vi.mocked(getTreasuryAccess).mockResolvedValue({ kind: "allowed", canWrite: true, companyId: "company", db: { from: () => ({ update }) } } as never);
  expect(await removeCalendarEvent(input.id)).toHaveProperty("error");
  expect(query.eq).toHaveBeenCalledWith("company_id", "company");
  expect(query.eq).toHaveBeenCalledWith("id", input.id);
  expect(syncCalendar).not.toHaveBeenCalled();
});
