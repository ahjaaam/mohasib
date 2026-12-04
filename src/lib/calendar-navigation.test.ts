import { expect, it } from "vitest";
import { calendarMonthDays, calendarMonths, calendarMonthRanges, calendarPeriod, shiftCalendarPeriod, upcomingCalendarEvents } from "./calendar-navigation";
import type { CalendarEvent } from "./workspace-calendar";

it("keeps Monday-first month grids complete across leap days and year boundaries", () => {
  const dates = calendarMonthDays("2028-02");
  expect(dates[0]).toBe("2028-01-31");
  expect(dates.at(-1)).toBe("2028-03-05");
  expect(dates).toContain("2028-02-29");
  expect(dates.length % 7).toBe(0);
  expect(calendarPeriod("2026-11-01", "week")).toEqual({ start: "2026-10-26", end: "2026-11-01" });
  expect(calendarPeriod("2028-02-29", "year")).toEqual({ start: "2028-01-01", end: "2028-12-31" });
  expect(calendarMonths("2028-01-01", "2028-12-31")).toHaveLength(12);
  expect(calendarPeriod("2026-12-31", "fourDays")).toEqual({ start: "2026-12-31", end: "2027-01-03" });
});
it("pages by exactly four days or a week and handles month/year navigation", () => {
  expect(shiftCalendarPeriod("2026-12-30", "fourDays", 1)).toBe("2027-01-03");
  expect(shiftCalendarPeriod("2027-01-03", "fourDays", -1)).toBe("2026-12-30");
  expect(shiftCalendarPeriod("2026-11-18", "week", -1)).toBe("2026-11-11");
  expect(shiftCalendarPeriod("2026-12-31", "month", 1)).toBe("2027-01-01");
  expect(shiftCalendarPeriod("2028-02-29", "year", 1)).toBe("2029-02-01");
  expect(shiftCalendarPeriod("2026-11-19", "year", -1)).toBe("2025-11-01");
});
it("combines overlapping visible and upcoming months into bounded Google queries", () => {
  expect(calendarMonths("2026-12-28", "2027-01-03")).toEqual(["2026-12", "2027-01"]);
  expect(calendarMonthRanges(["2026-11", "2026-12", "2026-11", "2027-01", "2028-01"])).toEqual([
    { start: "2026-11", end: "2027-01" }, { start: "2028-01", end: "2028-01" },
  ]);
});
it("upcoming cards exclude past/undated events and remain chronological regardless of the viewed month", () => {
  const event: CalendarEvent = { id: "one", title: "Réunion", date: "2026-11-20", kind: "event", source: "workspace", time: "10:00 – 11:00" };
  const events: CalendarEvent[] = [event, { ...event, id: "past", date: "2026-11-17" }, { ...event, id: "next", date: "2026-12-01" },
    { ...event, id: "earlier", time: "09:00 – 10:00" }, { ...event, id: "far", date: "2027-12-01" },
    { id: "undated", date: null, title: "Facture", kind: "in", source: "client", href: "/factures/1", amount: 5, currency: "MAD" }];
  expect(upcomingCalendarEvents(events, "2026-11-18", "2027-02-16").map(item => item.id)).toEqual(["earlier", "one", "next"]);
});
