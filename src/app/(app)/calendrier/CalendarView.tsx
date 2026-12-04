"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import { Card } from "@astryxdesign/core/Card";
import { Selector } from "@astryxdesign/core/Selector";
import { Heading } from "@astryxdesign/core/Heading";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import PageHeader from "@/components/PageHeader";
import type { CalendarAppointment } from "@/lib/calendar-events";
import type { DashboardDeadline } from "@/lib/dashboard-deadlines";
import { declarationEvents, type CalendarEvent, type CalendarFlow } from "@/lib/workspace-calendar";
import {
  addCalendarDays, calendarDates, calendarMonthDays, calendarMonths, calendarMonthRanges,
  calendarPeriod, shiftCalendarPeriod, upcomingCalendarEvents, type CalendarViewMode,
} from "@/lib/calendar-navigation";
import { removeCalendarEvent } from "./actions";
import CalendarDayGrid from "./CalendarDayGrid";
import CalendarEventContent from "./CalendarEventContent";
import CalendarEventDrawer from "./CalendarEventDrawer";

const viewLabels: Record<CalendarViewMode, string> = { month: "Mois", week: "Semaine", fourDays: "4 jours", year: "Année" };
const monthFormat = new Intl.DateTimeFormat("fr-MA", { month: "long", year: "numeric", timeZone: "UTC" });
const shortDateFormat = new Intl.DateTimeFormat("fr-MA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function CalendarView({ today, flows, deadlines, appointments, canWrite, canManageGoogle }: {
  today: string; flows: CalendarFlow[]; deadlines: DashboardDeadline[];
  appointments: CalendarAppointment[]; canWrite: boolean; canManageGoogle: boolean;
}) {
  const router = useRouter();
  const [anchor, setAnchor] = useState(today);
  const [view, setView] = useState<CalendarViewMode>("month");
  const [drawerDate, setDrawerDate] = useState<string | null>(null);
  const [googleEvents, setGoogleEvents] = useState<CalendarAppointment[]>([]);
  const [googleError, setGoogleError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [removing, setRemoving] = useState<string | null>(null);
  const surface = useRef<HTMLElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const period = calendarPeriod(anchor, view);
  const upcomingEnd = addCalendarDays(today, 90);
  const months = [...new Set([...calendarMonths(period.start, period.end), ...calendarMonths(today, upcomingEnd)])].sort();
  const rangesKey = JSON.stringify(calendarMonthRanges(months));

  useEffect(() => {
    if (!canManageGoogle) return;
    const controller = new AbortController();
    setGoogleError("");
    setGoogleEvents([]);
    const ranges = JSON.parse(rangesKey) as { start: string; end: string }[];
    Promise.all(ranges.map(async range => {
      const params = new URLSearchParams({ month: range.start, endMonth: range.end });
      const response = await fetch(`/api/integrations/google-calendar/events?${params}`, { signal: controller.signal, cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Impossible de charger Google Agenda.");
      return data.events as CalendarAppointment[];
    })).then(pages => { if (!controller.signal.aborted) setGoogleEvents(pages.flat()); })
      .catch(error => { if (!controller.signal.aborted) setGoogleError(error.message); });
    return () => controller.abort();
  }, [rangesKey, refresh, canManageGoogle]);

  useEffect(() => {
    if (!canManageGoogle) return;
    const update = () => setRefresh(value => value + 1);
    window.addEventListener("focus", update);
    return () => window.removeEventListener("focus", update);
  }, [canManageGoogle]);

  useEffect(() => {
    const element = surface.current;
    if (view !== "fourDays" || !element) return;
    let accumulated = 0;
    let lastNavigation = 0;
    const scroll = (event: WheelEvent) => {
      if (!event.shiftKey && Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      if (Date.now() - lastNavigation < 450) return;
      accumulated += event.shiftKey ? event.deltaY : event.deltaX;
      if (Math.abs(accumulated) < 60) return;
      const direction = accumulated > 0 ? 1 : -1;
      accumulated = 0; lastNavigation = Date.now();
      setAnchor(current => shiftCalendarPeriod(current, "fourDays", direction));
    };
    element.addEventListener("wheel", scroll, { passive: false });
    return () => element.removeEventListener("wheel", scroll);
  }, [view]);

  async function remove(id: string) {
    if (!window.confirm("Supprimer cet événement du calendrier ?")) return;
    setRemoving(id);
    try {
      const result = await removeCalendarEvent(id);
      if ("error" in result) { toast.error(result.error!); return; }
      if (result.warning) toast.error(result.warning); else toast.success("Événement supprimé.");
      router.refresh(); setRefresh(value => value + 1);
    } catch { toast.error("Impossible de supprimer l’événement. Réessayez."); }
    finally { setRemoving(null); }
  }
  const events: CalendarEvent[] = [...flows, ...appointments, ...googleEvents,
    ...months.flatMap(month => declarationEvents(deadlines, month))];
  const byDate = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    if (!event.date) continue;
    const daily = byDate.get(event.date) ?? [];
    daily.push(event); byDate.set(event.date, daily);
  }
  const upcoming = upcomingCalendarEvents(events, today, upcomingEnd);
  const title = view === "year" ? anchor.slice(0, 4) : view === "month" ? monthFormat.format(new Date(`${anchor.slice(0, 7)}-01`))
    : `${shortDateFormat.format(new Date(period.start))} – ${shortDateFormat.format(new Date(period.end))}`;
  const shift = (direction: number) => setAnchor(current => shiftCalendarPeriod(current, view, direction));
  const onRemove = canWrite ? (id: string) => void remove(id) : undefined;
  const onAdd = canWrite ? setDrawerDate : undefined;

  return <VStack gap={5}>
    <PageHeader title="Calendrier" icon={<Icon icon={CalendarDays} />} subtitle="Vos événements, encaissements, paiements et échéances"
      action={<>
        {canWrite && <Button label="Ajouter un événement" variant="primary" icon={<Icon icon={Plus} />} onClick={() => setDrawerDate(anchor)} />}
      </>} />
    {googleError && <Banner status="warning" title="Google Agenda" description={googleError} />}
    {drawerDate && <CalendarEventDrawer date={drawerDate} onClose={() => setDrawerDate(null)} onSaved={date => {
      setDrawerDate(null); setAnchor(date); router.refresh(); setRefresh(value => value + 1);
    }} />}
    <VStack gap={5} className="min-w-0 lg:!flex-row lg:items-start">
      <VStack as="section" aria-labelledby="calendar-period" gap={4} className="min-w-0 flex-1">
        <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap" aria-label="Navigation du calendrier">
          <HStack gap={3} vAlign="center" wrap="wrap">
            <HStack gap={1} vAlign="center">
              <Button label={`${viewLabels[view]} : période précédente`} tooltip="Période précédente" icon={<Icon icon="chevronLeft" />}
                isIconOnly size="sm" variant="ghost" onClick={() => shift(-1)} />
              <Button label={`${viewLabels[view]} : période suivante`} tooltip="Période suivante" icon={<Icon icon="chevronRight" />}
                isIconOnly size="sm" variant="ghost" onClick={() => shift(1)} />
            </HStack>
            <Heading level={3} accessibilityLevel={2} weight="semibold" id="calendar-period" className="capitalize" aria-live="polite">{title}</Heading>
          </HStack>
          <HStack gap={2} vAlign="center">
            <Button label="Aujourd’hui" size="sm" onClick={() => setAnchor(today)} />
            <Selector label="Affichage du calendrier" isLabelHidden size="sm" variant="secondary" value={view}
              options={Object.entries(viewLabels).map(([value, label]) => ({ value, label }))}
              onChange={value => setView(value as CalendarViewMode)} />
          </HStack>
        </HStack>

        <VStack as="section" ref={surface} aria-label={`Calendrier · ${viewLabels[view]}`} gap={3} tabIndex={0}
          className={view === "fourDays" ? "touch-pan-y" : undefined}
          onKeyDown={event => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "ArrowRight" || event.key === "ArrowLeft") { event.preventDefault(); shift(event.key === "ArrowRight" ? 1 : -1); }
          }}
          onTouchStart={event => { const point = event.touches[0]; touch.current = { x: point.clientX, y: point.clientY }; }}
          onTouchEnd={event => {
            const start = touch.current; touch.current = null;
            if (view !== "fourDays" || !start) return;
            const point = event.changedTouches[0]; const delta = start.x - point.clientX;
            if (Math.abs(delta) > 60 && Math.abs(delta) > Math.abs(start.y - point.clientY)) shift(delta > 0 ? 1 : -1);
          }}>
          {view === "year" ? <Grid columns={{ minWidth: 280, max: 2 }} gap={4}>
            {calendarMonths(period.start, period.end).map(month => <VStack key={month} as="section" gap={2} className="min-w-0">
              <Button label={monthFormat.format(new Date(`${month}-01`))} variant="ghost" size="sm" className="self-start capitalize"
                onClick={() => { setAnchor(`${month}-01`); setView("month"); }} />
              <CalendarDayGrid dates={calendarMonthDays(month)} month={month} today={today} byDate={byDate}
                onAdd={onAdd} onRemove={onRemove} removing={removing} compact />
            </VStack>)}
          </Grid> : <CalendarDayGrid dates={calendarDates(period.start, period.end)} month={view === "month" ? anchor.slice(0, 7) : undefined}
            today={today} byDate={byDate} onAdd={onAdd} onRemove={onRemove} removing={removing} expanded={view !== "month"} />}
        </VStack>
      </VStack>
      <VStack as="aside" aria-labelledby="calendar-upcoming" gap={3} className="min-w-0 w-full lg:w-72 lg:shrink-0">
        <Heading level={3} accessibilityLevel={2} weight="semibold" id="calendar-upcoming">Prochains événements</Heading>
        <Text type="supporting">Les prochains rendez-vous et échéances, à partir d’aujourd’hui.</Text>
        {upcoming.length > 0 ? <VStack gap={3}>
          {upcoming.map(event => <Card key={event.id} padding={3}>
            <VStack gap={2}>
              <Text type="label" color="secondary">{shortDateFormat.format(new Date(event.date!))}</Text>
              <CalendarEventContent event={event} onRemove={onRemove} removing={removing} />
            </VStack>
          </Card>)}
        </VStack> : <Text as="p" type="supporting">Aucun événement prévu dans les 90 prochains jours.</Text>}
      </VStack>
    </VStack>
  </VStack>;
}
