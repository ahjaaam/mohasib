import type { CalendarEvent } from "./workspace-calendar";

export type CalendarViewMode = "month" | "week" | "fourDays" | "year";
export function addCalendarDays(date: string, count: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + count);
  return value.toISOString().slice(0, 10);
}
export function calendarDates(start: string, end: string) {
  const dates: string[] = [];
  for (let date = start; date <= end; date = addCalendarDays(date, 1)) dates.push(date);
  return dates;
}
export function calendarMonths(start: string, end: string) {
  const months: string[] = [];
  for (let month = start.slice(0, 7); month <= end.slice(0, 7); ) {
    months.push(month);
    const [year, number] = month.split("-").map(Number);
    month = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
  }
  return months;
}
export function calendarMonthDays(month: string) {
  const [year, number] = month.split("-").map(Number);
  const first = `${month}-01`;
  const last = new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
  const start = addCalendarDays(first, -(new Date(first).getUTCDay() + 6) % 7);
  const end = addCalendarDays(last, 6 - (new Date(last).getUTCDay() + 6) % 7);
  return calendarDates(start, end);
}
export function calendarPeriod(anchor: string, view: CalendarViewMode) {
  if (view === "year") return { start: `${anchor.slice(0, 4)}-01-01`, end: `${anchor.slice(0, 4)}-12-31` };
  if (view === "month") {
    const dates = calendarMonthDays(anchor.slice(0, 7));
    return { start: dates[0], end: dates.at(-1)! };
  }
  const start = view === "week" ? addCalendarDays(anchor, -(new Date(anchor).getUTCDay() + 6) % 7) : anchor;
  return { start, end: addCalendarDays(start, view === "week" ? 6 : 3) };
}
export function shiftCalendarPeriod(anchor: string, view: CalendarViewMode, direction: number) {
  if (view === "fourDays" || view === "week") return addCalendarDays(anchor, direction * (view === "fourDays" ? 4 : 7));
  const [year, month] = anchor.split("-").map(Number);
  return new Date(Date.UTC(year + (view === "year" ? direction : 0), month - 1 + (view === "month" ? direction : 0), 1)).toISOString().slice(0, 10);
}
// Combine overlapping visible/upcoming ranges, so calendar navigation does not trigger
// one OAuth token refresh and Google request per month.
export function calendarMonthRanges(months: string[]) {
  const ranges: { start: string; end: string }[] = [];
  for (const month of [...new Set(months)].sort()) {
    const last = ranges.at(-1);
    if (last && calendarMonths(`${last.end}-01`, `${month}-01`).length === 2) last.end = month;
    else ranges.push({ start: month, end: month });
  }
  return ranges;
}
export function upcomingCalendarEvents(events: CalendarEvent[], today: string, end: string, limit = 6) {
  return events.filter(event => event.date && event.date >= today && event.date <= end)
    .sort((a, b) => a.date!.localeCompare(b.date!) || eventTime(a).localeCompare(eventTime(b)) || a.title.localeCompare(b.title, "fr"))
    .slice(0, limit);
}
function eventTime(event: CalendarEvent) {
  return event.kind === "event" && event.time && /^\d{2}:\d{2}/.test(event.time) ? event.time : "";
}
