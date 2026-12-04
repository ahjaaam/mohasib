import { expect, it } from "vitest";
import { calendarEventInput, googleAppointments } from "./calendar-events";

it("validates calendar dates and requires complete, ordered time ranges", () => {
  const event = { id: "0a12ab12-1234-4123-8123-123456789012", title: " Réunion ", description: "", date: "2026-11-18", startTime: null, endTime: null };
  expect(calendarEventInput.parse(event).title).toBe("Réunion");
  expect(calendarEventInput.safeParse({ ...event, date: "2026-02-30" }).success).toBe(false);
  expect(calendarEventInput.safeParse({ ...event, title: " " }).success).toBe(false);
  expect(calendarEventInput.safeParse({ ...event, startTime: "09:00" }).success).toBe(false);
  expect(calendarEventInput.safeParse({ ...event, startTime: "09:00", endTime: "08:00" }).success).toBe(false);
  expect(calendarEventInput.safeParse({ ...event, startTime: "09:00", endTime: "10:00" }).success).toBe(true);
});

it("clips multi-day Google events at the month boundaries and respects exclusive ends", () => {
  const events = googleAppointments([
    { id: "multi", start: { date: "2026-10-30" }, end: { date: "2026-11-03" } },
    { id: "cancelled", status: "cancelled", start: { date: "2026-11-01" } },
    { id: "own", start: { date: "2026-11-01" }, extendedProperties: { private: { mohasibDeadline: "key" } } },
    { id: "midnight", start: { dateTime: "2026-11-30T22:00:00Z" }, end: { dateTime: "2026-11-30T23:00:00Z" } },
  ], "2026-11", "primary");
  expect(events.map(event => event.date)).toEqual(["2026-11-01", "2026-11-02", "2026-11-30"]);
  expect(new Set(events.map(event => event.id)).size).toBe(3);
});
