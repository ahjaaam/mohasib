export const FINANCE_TIME_ZONE = "Africa/Casablanca";

const businessDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: FINANCE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
});

export function businessDate(instant = new Date()) {
  const parts = Object.fromEntries(businessDateFormat.formatToParts(instant).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function isFinancialDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const instant = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(+instant) && instant.toISOString().slice(0, 10) === value;
}

export function addFinancialDays(date: string, days: number) {
  if (!isFinancialDate(date) || !Number.isSafeInteger(days)) throw new RangeError("Date comptable invalide.");
  const instant = new Date(`${date}T00:00:00Z`);
  instant.setUTCDate(instant.getUTCDate() + days);
  return instant.toISOString().slice(0, 10);
}

export function financialWeek(date: string) {
  if (!isFinancialDate(date)) throw new RangeError("Date comptable invalide.");
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const from = addFinancialDays(date, -((weekday + 6) % 7));
  return { from, until: addFinancialDays(from, 7) };
}

export function inFinancialPeriod(date: string, period: { from: string; until: string }) {
  return date >= period.from && date < period.until;
}
