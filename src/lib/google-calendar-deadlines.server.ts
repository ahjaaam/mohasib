import "server-only";

import { calendarMonths } from "./calendar-navigation";
import { loadWorkspaceCalendarEvents } from "./calendar-events.server";
import { googleAppointments, nextDate, type CalendarAppointment, type GoogleEvent } from "./calendar-events";
import { createHash } from "node:crypto";
import { formatDateInTimeZone, mergeDashboardDeadlines, parseDeadlineDate, type DashboardDeadline } from "./dashboard-deadlines";
import { appOrigin, decodeTokenPayload, encodeTokenPayload } from "./email-oauth";
import { settingsTabAllowedOnPlan } from "./settings-navigation";
import { createAdminClient } from "./supabase/admin";
import { createClient } from "./supabase/server";
import { getUserAccessProfile, resolveTeamContext } from "./team";

export const CALENDAR_SETTINGS = "/integrations-connectees";
export const CALENDAR_CALLBACK = "/api/oauth/google-calendar/callback";
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
export const CALENDAR_READ_SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
const TIME_ZONE = "Africa/Casablanca";
const TABLE = "google_calendar_deadline_connections";
const API = "https://www.googleapis.com/calendar/v3";

type Connection = {
  google_subject: string | null;
  google_email: string | null;
  calendar_id: string | null;
  refresh_token_encrypted: string | null;
  last_synced_at: string | null;
};

type Credentials = {
  access_token: string;
  refresh_token?: string;
  scope?: string;
};

export class CalendarError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function calendarOAuthConfig() {
  return {
    clientId: process.env.GOOGLE_CALENDAR_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET,
  };
}

export function calendarRedirectUri(request: Request) {
  return new URL(CALENDAR_CALLBACK, appOrigin(request)).href;
}

export async function calendarOwner(allowDisconnect = false) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new CalendarError(401, "Connectez-vous à Mohasib.");

  const [access, context] = await Promise.all([getUserAccessProfile(user.id), resolveTeamContext(user.id)]);
  if (!access.isOwner || context?.ownerId !== user.id || (!allowDisconnect && !settingsTabAllowedOnPlan("echeances", context.plan))) {
    throw new CalendarError(403, "Votre compte n’a pas accès à cette intégration.");
  }
  return user.id;
}

export async function calendarStatus(userId: string) {
  const { data, error } = await createAdminClient().from(TABLE)
    .select("google_email,last_synced_at,refresh_token_encrypted").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  const connected = !!data?.refresh_token_encrypted;
  const { clientId, clientSecret } = calendarOAuthConfig();
  const payload = connected ? decodeTokenPayload<{ scopes?: string[] }>(data.refresh_token_encrypted) : null;
  return {
    needsReconnect: connected && !payload?.scopes?.includes(CALENDAR_READ_SCOPE),
    configured: !!(clientId && clientSecret),
    connected,
    email: connected ? data.google_email : null,
    lastSyncedAt: connected ? data.last_synced_at : null,
  };
}

async function withConnection(
  userId: string,
  operation: (connection: Connection, update: (values: Partial<Connection>) => Promise<void>, signal: AbortSignal) => Promise<void>,
) {
  const admin = createAdminClient();
  const { error: initError } = await admin.from(TABLE).upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
  if (initError) throw initError;

  const now = new Date();
  const lockUntil = new Date(now.getTime() + 120_000).toISOString();
  const { data, error } = await admin.from(TABLE).update({ sync_lock_until: lockUntil }).eq("user_id", userId)
    .or(`sync_lock_until.is.null,sync_lock_until.lt.${now.toISOString()}`)
    .select("google_subject,google_email,calendar_id,refresh_token_encrypted,last_synced_at").maybeSingle();
  if (error) throw error;
  if (!data) throw new CalendarError(409, "Une opération Google Agenda est déjà en cours.");

  async function update(values: Partial<Connection>) {
    const result = await admin.from(TABLE).update(values).eq("user_id", userId)
      .eq("sync_lock_until", lockUntil).select("user_id").single();
    if (result.error) throw result.error;
  }

  try {
    await operation(data, update, AbortSignal.timeout(50_000));
  } finally {
    await admin.from(TABLE).update({ sync_lock_until: null }).eq("user_id", userId).eq("sync_lock_until", lockUntil);
  }
}

async function googleToken(params: Record<string, string>, signal: AbortSignal): Promise<Credentials> {
  const { clientId, clientSecret } = calendarOAuthConfig();
  if (!clientId || !clientSecret) throw new CalendarError(503, "Google Agenda est indisponible sur ce serveur.");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ ...params, client_id: clientId, client_secret: clientSecret }),
    signal,
  });
  const token = await response.json();
  if (token.error === "invalid_grant") {
    throw new CalendarError(401, "Autorisation Google expirée. Reconnectez votre compte Google.");
  }
  if (!response.ok || !token.access_token) throw new CalendarError(502, "Impossible d’obtenir l’autorisation Google Agenda.");
  return token;
}

export async function connectCalendar(userId: string, code: string, redirectUri: string) {
  await withConnection(userId, async (connection, update, signal) => {
    const token = await googleToken({ grant_type: "authorization_code", code, redirect_uri: redirectUri }, signal);
    if (!token.refresh_token || ![CALENDAR_SCOPE, CALENDAR_READ_SCOPE].every(scope => token.scope?.split(" ").includes(scope))) {
      throw new CalendarError(403, "Autorisez l’accès à Google Agenda pour connecter votre compte.");
    }
    const profile = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${token.access_token}` },
      signal,
    });
    if (!profile.ok) throw new CalendarError(502, "Impossible d’identifier le compte Google.");
    const { sub, email } = await profile.json();
    if (typeof sub !== "string" || typeof email !== "string") throw new CalendarError(502, "Compte Google introuvable.");
    const sameAccount = sub === connection.google_subject;
    await update({
      google_subject: sub,
      google_email: email,
      calendar_id: sameAccount ? connection.calendar_id : null,
      refresh_token_encrypted: encodeTokenPayload({ refresh_token: token.refresh_token, scopes: token.scope?.split(" ") }),
      last_synced_at: sameAccount ? connection.last_synced_at : null,
    });
  });
}

export async function disconnectCalendar(userId: string) {
  await withConnection(userId, async (_connection, update) => {
    // Keep the calendar reference so reconnecting the same Google account can reuse it.
    await update({ refresh_token_encrypted: null, google_email: null });
  });
}

type DeadlineEvent = {
  id: string;
  summary: string;
  description?: string;
  start: { date: string } | { dateTime: string; timeZone: string };
  end: { date: string } | { dateTime: string; timeZone: string };
  transparency: "transparent";
  extendedProperties: { private: { mohasibDeadline?: string; mohasibEvent?: string } };
};

function deadlineCalendarEvents(deadlines: DashboardDeadline[] | null, today: string) {
  const events = new Map<string, DeadlineEvent>();
  for (const deadline of mergeDashboardDeadlines(deadlines, parseDeadlineDate(today))) {
    if (deadline.date < today || !/^\d{4}-\d{2}-\d{2}$/.test(deadline.date)) continue;
    const day = new Date(`${deadline.date}T00:00:00Z`);
    if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== deadline.date) continue;
    day.setUTCDate(day.getUTCDate() + 1);
    const key = createHash("sha256").update(JSON.stringify([deadline.id, deadline.source === "automatic" ? deadline.date : null])).digest("hex");
    events.set(key, {
      id: key,
      summary: deadline.title,
      start: { date: deadline.date },
      end: { date: day.toISOString().slice(0, 10) },
      transparency: "transparent",
      extendedProperties: { private: { mohasibDeadline: key } },
    });
  }
  return events;
}

export async function syncCalendar(userId: string) {
  await withConnection(userId, async (connection, update, signal) => {
    if (!connection.refresh_token_encrypted) throw new CalendarError(409, "Connectez d’abord Google Agenda.");
    const credentials = decodeTokenPayload<{ refresh_token: string; scopes?: string[] }>(connection.refresh_token_encrypted);
    const { refresh_token } = credentials;
    const [token, { data: preferences, error: preferencesError }] = await Promise.all([
      googleToken({ grant_type: "refresh_token", refresh_token }, signal),
      createAdminClient().from("user_preferences").select("dashboard_deadlines").eq("user_id", userId).abortSignal(signal).maybeSingle(),
    ]);
    if (preferencesError) throw preferencesError;
    if (token.refresh_token && token.refresh_token !== refresh_token) {
      await update({ refresh_token_encrypted: encodeTokenPayload({ ...credentials, refresh_token: token.refresh_token }) });
    }

    function google(path: string, method = "GET", body?: unknown) {
      return fetch(`${API}${path}`, {
        method,
        cache: "no-store",
        headers: { Authorization: `Bearer ${token.access_token}`, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal,
      });
    }
    function check(response: Response) {
      if (response.status === 401) throw new CalendarError(401, "Autorisation Google expirée. Reconnectez votre compte Google.");
      if (!response.ok) throw new CalendarError(502, "La synchronisation Google Agenda a échoué. Vous pouvez réessayer.");
    }

    let calendarId = connection.calendar_id;
    if (calendarId) {
      const calendar = await google(`/calendars/${encodeURIComponent(calendarId)}`);
      if ([404, 410].includes(calendar.status)) calendarId = null;
      else check(calendar);
    }
    if (!calendarId) {
      const response = await google("/calendars", "POST", { summary: "Mohasib — Échéances", timeZone: TIME_ZONE });
      check(response);
      const calendar = await response.json();
      if (typeof calendar.id !== "string" || !calendar.id) {
        throw new CalendarError(502, "Impossible de créer l’agenda Mohasib.");
      }
      calendarId = calendar.id;
      await update({ calendar_id: calendarId, last_synced_at: null });
    }

    const today = formatDateInTimeZone(new Date(), TIME_ZONE);
    const desired = deadlineCalendarEvents(preferences?.dashboard_deadlines ?? null, today);
    const localEvents = await loadWorkspaceCalendarEvents(createAdminClient(), { ownerId: userId }, signal);
    for (const row of localEvents ?? []) {
      const key = createHash("sha256").update(`workspace-event:${row.id}`).digest("hex");
      desired.set(key, {
        id: key, summary: row.title, description: row.description,
        start: row.start_time ? { dateTime: `${row.event_date}T${row.start_time}`, timeZone: TIME_ZONE } : { date: row.event_date },
        end: row.end_time ? { dateTime: `${row.event_date}T${row.end_time}`, timeZone: TIME_ZONE } : { date: nextDate(row.event_date) },
        transparency: "transparent", extendedProperties: { private: { mohasibEvent: key } },
      });
    }
    const existing: GoogleEvent[] = [];
    const eventsPath = `/calendars/${encodeURIComponent(calendarId)}/events`;
    const params = new URLSearchParams({ fields: "nextPageToken,items(id,summary,description,start,end,extendedProperties/private)", maxResults: "2500" });
    do {
      const response = await google(`${eventsPath}?${params}`);
      check(response);
      const page = await response.json();
      existing.push(...(page.items ?? []));
      params.delete("pageToken");
      if (page.nextPageToken) params.set("pageToken", page.nextPageToken);
    } while (params.has("pageToken"));

    const retainedIds = new Set<string>();
    const byKey = new Map(existing.map(event => [(event.extendedProperties?.private?.mohasibDeadline ?? event.extendedProperties?.private?.mohasibEvent), event]));
    for (const [key, { id, ...event }] of desired) {
      const current = byKey.get(key);
      if (current) {
        retainedIds.add(current.id);
        // Google returns offsets for timed events; compare the wall time in our timezone.
        const boundary = (value: { date?: string; dateTime?: string } | undefined) => value?.date ?? (value?.dateTime
          ? new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date(value.dateTime)).replace(" ", "T") : "");
        const desiredBoundary = (value: typeof event.start) => "date" in value ? value.date : value.dateTime;
        if (current.summary !== event.summary || (current.description ?? "") !== (event.description ?? "")
          || boundary(current.start) !== desiredBoundary(event.start) || boundary(current.end) !== desiredBoundary(event.end)) {
          check(await google(`${eventsPath}/${encodeURIComponent(current.id)}`, "PATCH", event));
        }
        continue;
      }
      const response = await google(eventsPath, "POST", { ...event, id });
      if (response.status !== 409) check(response);
      else {
        const retry = await google(`${eventsPath}/${id}`, "PATCH", { ...event, status: "confirmed" });
        if ([404, 410].includes(retry.status)) check(await google(eventsPath, "POST", event));
        else check(retry);
      }
    }

    for (const event of existing) {
      const start = event.start?.date ?? event.start?.dateTime?.slice(0, 10);
      const marker = event.extendedProperties?.private;
      if (retainedIds.has(event.id) || (!marker?.mohasibDeadline && !marker?.mohasibEvent)) continue;
      if (!marker?.mohasibEvent && (!start || start < today)) continue;
      const removed = await google(`${eventsPath}/${encodeURIComponent(event.id)}`, "DELETE");
      if (![404, 410].includes(removed.status)) check(removed);
    }
    await update({ last_synced_at: new Date().toISOString() });
  });
}


export async function readGoogleCalendarEvents(userId: string, month: string, endMonth = month): Promise<{ connected: boolean; events: CalendarAppointment[] }> {
  const { data: connection, error } = await createAdminClient().from(TABLE)
    .select("calendar_id,refresh_token_encrypted").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!connection?.refresh_token_encrypted) return { connected: false, events: [] };
  const credentials = decodeTokenPayload<{ refresh_token: string; scopes?: string[] }>(connection.refresh_token_encrypted);
  if (!credentials.scopes?.includes(CALENDAR_READ_SCOPE)) throw new CalendarError(401, "Reconnectez Google Agenda depuis les intégrations pour afficher vos événements Google.");
  const signal = AbortSignal.timeout(25_000);
  const token = await googleToken({ grant_type: "refresh_token", refresh_token: credentials.refresh_token }, signal);
  const year = Number(month.slice(0, 4));
  const endYear = Number(endMonth.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const endMonthNumber = Number(endMonth.slice(5, 7));
  // Pad UTC bounds so events crossing Casablanca midnight are included, then clip locally.
  const params = new URLSearchParams({
    timeMin: new Date(Date.UTC(year, monthNumber - 1, 0)).toISOString(),
    timeMax: new Date(Date.UTC(endYear, endMonthNumber, 2)).toISOString(),
    singleEvents: "true", maxResults: "2500", timeZone: TIME_ZONE,
  });
  const events: CalendarAppointment[] = [];
  for (const calendarId of new Set(["primary", connection.calendar_id].filter((id): id is string => !!id))) {
    params.delete("pageToken");
    do {
      const response = await fetch(`${API}/calendars/${encodeURIComponent(calendarId)}/events?${params}`, {
        headers: { Authorization: `Bearer ${token.access_token}` }, cache: "no-store", signal,
      });
      if ([401, 403].includes(response.status)) throw new CalendarError(401, "Reconnectez Google Agenda depuis les intégrations pour autoriser la lecture de vos événements.");
      if (!response.ok) throw new CalendarError(502, "Impossible de charger les événements Google Agenda.");
      const page = await response.json();
      for (const visibleMonth of calendarMonths(`${month}-01`, `${endMonth}-01`)) {
        events.push(...googleAppointments(page.items ?? [], visibleMonth, calendarId));
      }
      params.delete("pageToken");
      if (page.nextPageToken) params.set("pageToken", page.nextPageToken);
    } while (params.has("pageToken"));
  }
  return { connected: true, events };
}
