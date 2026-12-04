import { describe, expect, it } from "vitest";
import { calculateAccountingStreak } from "./accounting-streak";

describe("calculateAccountingStreak", () => {
  const now = new Date("2026-10-29T12:00:00.000Z");

  it("counts consecutive activity weeks including the current week", () => {
    expect(calculateAccountingStreak([
      "2026-10-28T10:00:00.000Z",
      "2026-10-21T10:00:00.000Z",
      "2026-10-12T10:00:00.000Z",
    ], now)).toMatchObject({ current: 3, activeThisWeek: true, previousBest: 0 });
  });

  it("keeps a streak alive during an unfinished current week", () => {
    expect(calculateAccountingStreak([
      "2026-10-21T10:00:00.000Z",
      "2026-10-12T10:00:00.000Z",
    ], now)).toMatchObject({ current: 2, activeThisWeek: false });
  });

  it("reports the best completed run when there is no current streak", () => {
    expect(calculateAccountingStreak([
      "2026-09-16T10:00:00.000Z",
      "2026-09-09T10:00:00.000Z",
      "2026-08-05T10:00:00.000Z",
    ], now)).toMatchObject({ current: 0, activeThisWeek: false, previousBest: 2 });
  });
});
