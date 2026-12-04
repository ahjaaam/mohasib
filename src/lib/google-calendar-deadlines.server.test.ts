import { afterEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/account-owner", () => ({ resolveAccountOwnerId: vi.fn() }));
vi.mock("./supabase/admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("./supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("./team", () => ({ getUserAccessProfile: vi.fn(), resolveTeamContext: vi.fn() }));

import { createOAuthState, encodeTokenPayload, verifyOAuthState } from "./email-oauth";
import { createAdminClient } from "./supabase/admin";
import { CALENDAR_READ_SCOPE, readGoogleCalendarEvents, syncCalendar } from "./google-calendar-deadlines.server";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("binds Calendar consent to the calendar provider, owner and browser cookie", () => {
  vi.stubEnv("EMAIL_TOKEN_SECRET", "local-test-signing-key");
  const state = createOAuthState("google-calendar", "owner");

  expect(verifyOAuthState(state, state, "google-calendar", "owner")).toBeTruthy();
  expect(verifyOAuthState(state, state, "gmail", "owner")).toBeNull();
  expect(verifyOAuthState(state, state, "google-calendar", "other-owner")).toBeNull();
  expect(verifyOAuthState(state, undefined, "google-calendar", "owner")).toBeNull();
});

it("reuses event IDs, applies edits and removes only obsolete future deadlines", async () => {
  vi.setSystemTime(new Date("2026-12-30T23:30:00Z"));
  vi.stubEnv("GOOGLE_CALENDAR_CLIENT_ID", "calendar-client");
  vi.stubEnv("GOOGLE_CALENDAR_CLIENT_SECRET", "calendar-secret");
  vi.stubEnv("EMAIL_TOKEN_SECRET", "local-test-signing-key");

  const connection = {
    calendar_id: null,
    refresh_token_encrypted: encodeTokenPayload({ refresh_token: "refresh" }),
  };
  const localEvents: import("./calendar-events").WorkspaceEventRow[] = [];
  const preferences = {
    dashboard_deadlines: [
      { id: "manual", title: "Assurance", date: "2026-12-31" },
      { id: "removed", title: "À supprimer", date: "2027-01-10" },
      { id: "invalid", title: "Date invalide", date: "2027-02-30" },
    ],
  };
  const query = {
    eq: () => query,
    or: () => query,
    select: () => query,
    single: () => ({ data: { user_id: "owner" } }),
    maybeSingle: () => ({ data: connection }),
  };
  vi.mocked(createAdminClient).mockReturnValue({
    from: (table: string) => table === "workspace_calendar_events"
      ? { select: () => ({ is: () => ({ order: () => ({ range: () => ({ eq: () => ({ abortSignal: () => ({ returns: () => ({ data: localEvents }) }) }) }) }) }) }) }
      : table === "user_preferences"
      ? { select: () => ({ eq: () => ({ abortSignal: () => ({ maybeSingle: () => ({ data: preferences }) }) }) }) }
      : {
        upsert: () => ({}),
        update: (values: Partial<typeof connection>) => {
          Object.assign(connection, values);
          return query;
        },
      },
  } as unknown as ReturnType<typeof createAdminClient>);

  const historic = {
    id: "historic",
    summary: "Historique",
    start: { date: "2026-12-01" },
    extendedProperties: { private: { mohasibDeadline: "historic" } },
  };
  const personal = { id: "personal", summary: "Personnel", start: { date: "2027-01-10" } };
  const events = new Map<string, { id: string; summary: string; start: { date: string } }>([
    [historic.id, historic], [personal.id, personal],
  ]);
  const mutations: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, options: RequestInit) => {
    const path = new URL(url).pathname;
    const method = options.method;
    if (path === "/token") return Response.json({ access_token: "access" });
    if (path === "/calendar/v3/calendars" && method === "POST") {
      mutations.push("create calendar");
      return Response.json({ id: "calendar" });
    }
    if (path.endsWith("/calendars/calendar")) return Response.json({ id: "calendar" });
    if (path.endsWith("/events") && method === "GET") return Response.json({ items: [...events.values()] });
    const id = path.split("/").at(-1)!;
    mutations.push(method!);
    if (method === "DELETE") {
      events.delete(id);
      return new Response(null, { status: 204 });
    }
    const event = JSON.parse(String(options.body));
    for (const field of ["start", "end"]) {
      if (event[field]?.dateTime) event[field].dateTime += "+01:00";
    }
    const saved = method === "PATCH" ? { ...events.get(id), ...event } : event;
    events.set(saved.id, saved);
    return Response.json(saved);
  }));

  await syncCalendar("owner");
  const manual = [...events.values()].find(event => event.summary === "Assurance")!;
  expect(manual).toMatchObject({ start: { date: "2026-12-31" }, end: { date: "2027-01-01" } });
  expect([...events.values()].some(event => event.summary === "Date invalide")).toBe(false);
  const firstRun = [...mutations];

  await syncCalendar("owner");
  expect(mutations).toEqual(firstRun);

  preferences.dashboard_deadlines = [{ id: "manual", title: "Assurance modifiée", date: "2027-01-02" }];
  await syncCalendar("owner");

  expect(mutations.slice(firstRun.length)).toEqual(["PATCH", "DELETE"]);
  expect(events.get(manual.id)).toMatchObject({ summary: "Assurance modifiée", start: { date: "2027-01-02" } });
  expect(events.get(historic.id)).toEqual(historic);
  expect(events.get(personal.id)).toEqual(personal);

  localEvents.push({ id: "local-id", title: "Rendez-vous", description: "Bilan", event_date: "2027-01-04", start_time: null, end_time: null, removed_at: null });
  await syncCalendar("owner");
  const appointment = [...events.values()].find(event => event.summary === "Rendez-vous")!;
  expect(appointment).toMatchObject({ start: { date: "2027-01-04" }, end: { date: "2027-01-05" }, description: "Bilan" });
  localEvents[0].start_time = "09:00:00";
  localEvents[0].end_time = "10:00:00";
  await syncCalendar("owner");
  expect(events.get(appointment.id)).toMatchObject({
    start: { dateTime: "2027-01-04T09:00:00+01:00", timeZone: "Africa/Casablanca" },
    end: { dateTime: "2027-01-04T10:00:00+01:00", timeZone: "Africa/Casablanca" },
  });
  const mutationCount = mutations.length;
  await syncCalendar("owner");
  expect(mutations.length).toBe(mutationCount);
  localEvents.length = 0;
  await syncCalendar("owner");
  expect(events.has(appointment.id)).toBe(false);
  expect(events.get(personal.id)).toEqual(personal);
});


it("requires renewed consent before reading personal Google events from an older connection", async () => {
  vi.stubEnv("EMAIL_TOKEN_SECRET", "local-test-signing-key");
  vi.mocked(createAdminClient).mockReturnValue({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => ({ data: {
      refresh_token_encrypted: encodeTokenPayload({ refresh_token: "old" }), calendar_id: "mohasib",
    } }) }) }) }),
  } as unknown as ReturnType<typeof createAdminClient>);
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  await expect(readGoogleCalendarEvents("owner", "2026-11")).rejects.toMatchObject({ status: 401 });
  expect(fetchMock).not.toHaveBeenCalled();
});

it("loads recurring instances and every Google page without echoing exported Mohasib events", async () => {
  vi.stubEnv("EMAIL_TOKEN_SECRET", "local-test-signing-key");
  vi.stubEnv("GOOGLE_CALENDAR_CLIENT_ID", "calendar-client");
  vi.stubEnv("GOOGLE_CALENDAR_CLIENT_SECRET", "calendar-secret");
  vi.mocked(createAdminClient).mockReturnValue({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => ({ data: {
      refresh_token_encrypted: encodeTokenPayload({ refresh_token: "new", scopes: [CALENDAR_READ_SCOPE] }), calendar_id: "mohasib",
    } }) }) }) }),
  } as unknown as ReturnType<typeof createAdminClient>);
  const fetchMock = vi.fn(async (url: string) => {
    const parsed = new URL(url);
    if (parsed.pathname === "/token") return Response.json({ access_token: "access" });
    expect(parsed.searchParams.get("singleEvents")).toBe("true");
    if (parsed.pathname.includes("/primary/")) {
      if (parsed.searchParams.get("pageToken")) return Response.json({ items: [{ id: "second", summary: "Deuxième", start: { date: "2026-11-19" }, end: { date: "2026-11-20" } }] });
      return Response.json({ nextPageToken: "next", items: [{ id: "meeting", summary: "Réunion", start: { dateTime: "2026-11-18T23:30:00Z" }, end: { dateTime: "2026-11-19T00:30:00Z" } }] });
    }
    return Response.json({ items: [
      { id: "exported", summary: "Mohasib", start: { date: "2026-11-19" }, extendedProperties: { private: { mohasibEvent: "key" } } },
      { id: "custom", summary: "Ajout dans Google", start: { date: "2026-11-20" }, end: { date: "2026-11-21" } },
      { id: "december", summary: "Décembre", start: { date: "2026-12-20" }, end: { date: "2026-12-21" } },
      { id: "january", summary: "Janvier", start: { date: "2027-01-20" }, end: { date: "2027-01-21" } },
    ] });
  });
  vi.stubGlobal("fetch", fetchMock);
  const result = await readGoogleCalendarEvents("owner", "2026-11");
  expect(result.connected).toBe(true);
  expect(result.events.map(event => [event.title, event.date])).toEqual([
    ["Réunion", "2026-11-19"], ["Deuxième", "2026-11-19"], ["Ajout dans Google", "2026-11-20"],
  ]);
  expect(fetchMock).toHaveBeenCalledTimes(4);
  fetchMock.mockClear();
  const range = await readGoogleCalendarEvents("owner", "2026-11", "2027-01");
  expect(range.events.map(event => event.date)).toEqual(["2026-11-19", "2026-11-19", "2026-11-20", "2026-12-20", "2027-01-20"]);
  expect(fetchMock).toHaveBeenCalledTimes(4);
  for (const [url] of fetchMock.mock.calls) {
    const query = new URL(url);
    if (query.pathname.endsWith("/events")) expect(query.searchParams.get("timeMax")).toBe("2027-02-02T00:00:00.000Z");
  }
});
