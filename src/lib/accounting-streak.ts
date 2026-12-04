const DAY_MS = 86_400_000;

function startOfIsoWeek(date: Date) {
  const value = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = value.getUTCDay() || 7;
  value.setUTCDate(value.getUTCDate() - day + 1);
  return value;
}

function weekKey(date: Date) {
  return startOfIsoWeek(date).toISOString().slice(0, 10);
}

function previousWeek(key: string) {
  const value = new Date(`${key}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() - 7);
  return value.toISOString().slice(0, 10);
}

function runLength(weeks: Set<string>, startingAt: string) {
  let length = 0;
  let cursor = startingAt;
  while (weeks.has(cursor)) {
    length += 1;
    cursor = previousWeek(cursor);
  }
  return length;
}

export type AccountingStreak = {
  current: number;
  previousBest: number;
  activeThisWeek: boolean;
  daysLeftInWeek: number;
};

export function calculateAccountingStreak(
  activityDates: Array<string | null | undefined>,
  now = new Date(),
): AccountingStreak {
  const weeks = new Set(
    activityDates
      .filter((date): date is string => Boolean(date))
      .map((date) => new Date(date))
      .filter((date) => !Number.isNaN(date.getTime()) && date.getTime() <= now.getTime())
      .map(weekKey),
  );
  const currentWeek = weekKey(now);
  const priorWeek = previousWeek(currentWeek);
  const activeThisWeek = weeks.has(currentWeek);
  const current = activeThisWeek
    ? runLength(weeks, currentWeek)
    : runLength(weeks, priorWeek);

  const currentRunWeeks = new Set<string>();
  if (current > 0) {
    let cursor = activeThisWeek ? currentWeek : priorWeek;
    for (let index = 0; index < current; index += 1) {
      currentRunWeeks.add(cursor);
      cursor = previousWeek(cursor);
    }
  }

  let previousBest = 0;
  for (const key of weeks) {
    if (!currentRunWeeks.has(key)) previousBest = Math.max(previousBest, runLength(weeks, key));
  }

  const weekStart = startOfIsoWeek(now);
  const nextWeek = new Date(weekStart.getTime() + (7 * DAY_MS));
  const daysLeftInWeek = Math.max(1, Math.ceil((nextWeek.getTime() - now.getTime()) / DAY_MS));

  return { current, previousBest, activeThisWeek, daysLeftInWeek };
}
