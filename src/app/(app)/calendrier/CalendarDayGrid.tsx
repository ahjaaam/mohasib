"use client";

import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack } from "@astryxdesign/core/HStack";
import { Grid } from "@astryxdesign/core/Grid";
import { VStack } from "@astryxdesign/core/VStack";
import { Text } from "@astryxdesign/core/Text";
import type { CalendarEvent } from "@/lib/workspace-calendar";
import CalendarEventContent, { eventAppearance } from "./CalendarEventContent";

const weekdayFormat = new Intl.DateTimeFormat("fr-MA", { weekday: "short", timeZone: "UTC" });
const dateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "full", timeZone: "UTC" });
export default function CalendarDayGrid({ dates, month, today, byDate, onAdd, onRemove, removing, compact = false, expanded = false }: {
  dates: string[]; month?: string; today: string; byDate: Map<string, CalendarEvent[]>;
  onAdd?: (date: string) => void; onRemove?: (id: string) => void; removing: string | null;
  compact?: boolean; expanded?: boolean;
}) {
  const columns = expanded ? dates.length : 7;
  return <VStack gap={2} className="min-w-0 w-full">
    <Grid columns={columns} gap={0} className="border-0 bg-transparent">
      {dates.slice(0, columns).map(date => <VStack key={`weekday-${date}`} padding={2}
        className="min-w-0 border-0 bg-transparent">
        <Text type="supporting" justify="center">{weekdayFormat.format(new Date(date))}</Text>
      </VStack>)}
    </Grid>
    <VStack className="min-w-0 overflow-hidden rounded-lg border border-astryx-border bg-calendar-surface">
      <Grid columns={columns} gap={0}>
        {dates.map((date, index) => {
          const outside = month !== undefined && !date.startsWith(`${month}-`);
          const daily = compact && outside ? [] : byDate.get(date) ?? [];
          const label = `${dateFormat.format(new Date(date))}, ${daily.length} événement${daily.length === 1 ? "" : "s"}${onAdd ? ". Ajouter un événement" : ""}`;
          return <VStack key={date} gap={2} padding={compact ? 1 : 2}
            className={`relative min-w-0 border-astryx-border ${index % columns < columns - 1 ? "border-e" : ""} ${index < dates.length - columns ? "border-b" : ""} ${compact ? "min-h-16" : expanded ? "min-h-96" : "min-h-32"}`}>
            {!(compact && outside) && <>
              {onAdd && <Button label={label} aria-label={label} tooltip={compact && daily.length > 0 ? daily.map(event => event.title).join(" · ") : undefined} variant="calendar-day" width="100%"
                className="!absolute inset-0 z-0 !h-full" onClick={() => onAdd(date)}><></></Button>}
              <VStack gap={2} className="pointer-events-none relative z-10 min-w-0">
                <Text type="label" weight={date === today ? "bold" : "medium"} color={outside ? "disabled" : date === today ? "accent" : "secondary"}
                  aria-current={date === today ? "date" : undefined} display="block">
                  {Number(date.slice(8))}{expanded ? ` · ${new Intl.DateTimeFormat("fr-MA", { month: "short", timeZone: "UTC" }).format(new Date(date))}` : ""}
                </Text>
                {compact ? <HStack gap={1} wrap="wrap" aria-label={`${daily.length} événements`}>
                  {(Object.keys(eventAppearance) as CalendarEvent["kind"][]).map(kind => {
                    const count = daily.filter(event => event.kind === kind).length;
                    const appearance = eventAppearance[kind];
                    return count > 0 ? <HStack key={kind} gap={0.5} padding={0.5} className={`min-w-0 rounded ${appearance.classes}`}
                      aria-label={`${count} ${appearance.label}`}>
                      <Icon icon={appearance.icon} color="inherit" size="xsm" />
                      <Text type="supporting" color="inherit">{count}</Text>
                    </HStack> : null;
                  })}
                </HStack> : daily.map(event => <CalendarEventContent key={event.id} event={event} onRemove={onRemove} removing={removing} compact />)}
              </VStack>
            </>}
          </VStack>;
        })}
      </Grid>
    </VStack>
  </VStack>;
}
