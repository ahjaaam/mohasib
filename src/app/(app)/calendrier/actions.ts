"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { calendarEventInput, type CalendarEventInput } from "../../../lib/calendar-events";
import { calendarStatus, syncCalendar } from "../../../lib/google-calendar-deadlines.server";
import { getTreasuryAccess } from "../../../lib/treasury-access.server";

async function afterSave(ownerId: string) {
  revalidatePath("/calendrier");
  try {
    if ((await calendarStatus(ownerId)).connected) await syncCalendar(ownerId);
    return {};
  } catch {
    return { warning: "Événement enregistré dans Mohasib. La synchronisation Google Agenda a échoué ; réessayez depuis les intégrations." };
  }
}
export async function addCalendarEvent(input: CalendarEventInput) {
  const parsed = calendarEventInput.safeParse(input);
  if (!parsed.success) return { error: "Vérifiez le titre, la date et les heures de l’événement." };
  const access = await getTreasuryAccess();
  if (access.kind !== "allowed" || !access.canWrite) return { error: "Vous ne pouvez pas ajouter d’événement à ce calendrier." };
  const value = parsed.data;
  const values = { id: value.id, company_id: access.companyId, owner_id: access.ownerId, created_by: access.userId,
    title: value.title, description: value.description, event_date: value.date, start_time: value.startTime, end_time: value.endTime };
  const { error } = await access.db.from("workspace_calendar_events").insert(values);
  if (error) {
    // A retry after an interrupted response must not create another event.
    if (error.code !== "23505") return { error: "Impossible d’enregistrer l’événement. Réessayez." };
    const { start_time, end_time, ...fields } = values;
    let query = access.db.from("workspace_calendar_events").select("id").match(fields).is("removed_at", null);
    query = start_time === null ? query.is("start_time", null) : query.eq("start_time", start_time);
    query = end_time === null ? query.is("end_time", null) : query.eq("end_time", end_time);
    const existing = await query.maybeSingle();
    if (!existing.data) return { error: "Impossible d’enregistrer l’événement. Réessayez." };
  }
  return afterSave(access.ownerId);
}
export async function removeCalendarEvent(id: string) {
  if (!z.uuid().safeParse(id).success) return { error: "Événement invalide." };
  const access = await getTreasuryAccess();
  if (access.kind !== "allowed" || !access.canWrite) return { error: "Vous ne pouvez pas supprimer cet événement." };
  const { data, error } = await access.db.from("workspace_calendar_events").update({ removed_at: new Date().toISOString() })
    .eq("company_id", access.companyId).eq("id", id).is("removed_at", null).select("id").maybeSingle();
  if (error || !data) return { error: "Impossible de supprimer l’événement. Rechargez le calendrier." };
  return afterSave(access.ownerId);
}
