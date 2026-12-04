import { z } from "zod";
import { isIsoDate } from "./chat-agent";
import { formatDateInTimeZone } from "./dashboard-deadlines";

export const calendarEventInput = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000),
  date: z.string().refine(isIsoDate),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
}).refine(value => (!value.startTime && !value.endTime)
  || (value.startTime && value.endTime && value.endTime > value.startTime), {
  message: "Choisissez une heure de fin après l’heure de début.",
});
export type CalendarEventInput = z.infer<typeof calendarEventInput>;
export type WorkspaceEventRow = {
  id: string; title: string; description: string; event_date: string;
  start_time: string | null; end_time: string | null; removed_at: string | null;
};
export type CalendarAppointment = {
  id: string; date: string; title: string; kind: "event";
  source: "workspace" | "google"; description?: string; href?: string; time?: string;
};
export function workspaceAppointment(row: WorkspaceEventRow): CalendarAppointment {
  return { id: row.id, date: row.event_date, title: row.title, description: row.description,
    kind: "event", source: "workspace",
    time: row.start_time ? `${row.start_time.slice(0, 5)} – ${row.end_time?.slice(0, 5)}` : "Toute la journée" };
}
export function nextDate(date: string) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}
export type GoogleEvent = {
  id: string; summary?: string; description?: string; htmlLink?: string; status?: string;
  start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string };
  extendedProperties?: { private?: { mohasibDeadline?: string; mohasibEvent?: string } };
};
// Google uses exclusive end dates. Project every overlapping day into the month,
// and convert timed events to the workspace timezone rather than slicing UTC.
export function googleAppointments(events: GoogleEvent[], month: string, calendarId: string): CalendarAppointment[] {
  const time = new Intl.DateTimeFormat("fr-MA", { timeZone: "Africa/Casablanca", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const monthEnd = nextDate(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10));
  return events.flatMap(event => {
    if (event.status === "cancelled" || event.extendedProperties?.private?.mohasibDeadline || event.extendedProperties?.private?.mohasibEvent) return [];
    const start = event.start?.date ?? (event.start?.dateTime ? formatDateInTimeZone(new Date(event.start.dateTime), "Africa/Casablanca") : null);
    const end = event.end?.date ?? (event.end?.dateTime ? nextDate(formatDateInTimeZone(new Date(new Date(event.end.dateTime).getTime() - 1), "Africa/Casablanca")) : start && nextDate(start));
    if (!start || !end || !isIsoDate(start) || !isIsoDate(end)) return [];
    const result: CalendarAppointment[] = [];
    for (let date = start < `${month}-01` ? `${month}-01` : start; date < end && date < monthEnd; date = nextDate(date)) {
      result.push({ id: `google-${calendarId}-${event.id}-${date}`, date, title: event.summary || "Sans titre", description: event.description,
        href: event.htmlLink?.startsWith("https://") ? event.htmlLink : undefined,
        kind: "event", source: "google", time: event.start?.dateTime ? time.format(new Date(event.start.dateTime)) : "Toute la journée" });
    }
    return result;
  });
}
