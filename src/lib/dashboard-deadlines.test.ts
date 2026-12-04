import { describe, expect, it } from "vitest";
import { differenceInCalendarDays, formatDateInTimeZone, parseDeadlineDate } from "./dashboard-deadlines";

describe("formatDateInTimeZone", () => {
  it("returns a stable calendar date for the requested time zone", () => {
    const instant = new Date("2026-10-28T23:30:00.000Z");

    expect(formatDateInTimeZone(instant, "Africa/Casablanca")).toBe("2026-10-29");
    expect(formatDateInTimeZone(instant, "America/New_York")).toBe("2026-10-28");
  });
});

describe("differenceInCalendarDays", () => {
  it("counts calendar boundaries without timezone or daylight-saving drift", () => {
    expect(
      differenceInCalendarDays(
        parseDeadlineDate("2027-02-28"),
        parseDeadlineDate("2026-10-29"),
      ),
    ).toBe(122);
  });
});
