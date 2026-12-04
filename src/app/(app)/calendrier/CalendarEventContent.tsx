"use client";

import NextLink from "next/link";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, FileClock, Trash2 } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import type { CalendarEvent } from "@/lib/workspace-calendar";

export const eventAppearance = {
  in: { label: "À recevoir", icon: ArrowDownLeft, classes: "bg-calendar-green text-calendar-green-text border-calendar-green-border" },
  out: { label: "À payer", icon: ArrowUpRight, classes: "bg-calendar-red text-calendar-red-text border-calendar-red-border" },
  event: { label: "Événement", icon: CalendarDays, classes: "bg-calendar-blue text-calendar-blue-text border-calendar-blue-border" },
  declaration: { label: "Déclaration", icon: FileClock, classes: "bg-calendar-purple text-calendar-purple-text border-calendar-purple-border" },
} as const;
const sourceLabels = {
  workspace: "Mohasib", google: "Google Agenda", client: "Facture client", supplier: "Facture fournisseur",
  treasury: "Prévision de trésorerie", automatic: "Échéance fiscale", manual: "Échéance personnalisée",
};
const amountFormat = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CalendarEventContent({ event, onRemove, removing, compact = false }: {
  event: CalendarEvent; onRemove?: (id: string) => void; removing: string | null; compact?: boolean;
}) {
  const appearance = eventAppearance[event.kind];
  const external = event.kind === "declaration" || event.source === "google";
  const removeButton = event.source === "workspace" && onRemove ? <Button label={`Supprimer ${event.title}`} tooltip="Supprimer l’événement"
    size="sm" variant="ghost" isIconOnly icon={<Icon icon={Trash2} color="inherit" />}
    isLoading={removing === event.id} isDisabled={removing !== null && removing !== event.id}
    className="pointer-events-auto shrink-0 !text-inherit" onClick={() => onRemove(event.id)} /> : null;
  return <VStack gap={1} padding={compact ? 1 : 2} className={`min-w-0 rounded-md border ${appearance.classes}`}>
    <HStack gap={1} vAlign="start" hAlign="between" className="min-w-0">
      <HStack gap={1} vAlign="start" className="min-w-0 flex-1">
        {!compact && <Icon icon={appearance.icon} size="xsm" color="inherit" />}
        <Text type={compact ? "supporting" : "label"} weight="semibold" color="inherit" wordBreak="break-word" textWrap="wrap" className="min-w-0 flex-1">
          {event.href ? <Link as={external ? undefined : NextLink} href={event.href} isExternalLink={external}
            newTabLabel={external ? "(nouvel onglet)" : undefined} className="pointer-events-auto !text-inherit whitespace-normal break-words">{event.title}</Link> : event.title}
        </Text>
      </HStack>
      {!compact && removeButton}
    </HStack>
    <Text type="supporting" color="inherit" wordBreak="break-word">{appearance.label} · {sourceLabels[event.source]}</Text>
    {(event.kind === "in" || event.kind === "out") && <Text type="label" color="inherit" hasTabularNumbers wordBreak="break-word">
      {event.kind === "in" ? "+" : "−"}{amountFormat.format(event.amount)} {event.currency}
    </Text>}
    {event.kind === "event" && <>
      {event.time && <Text type="supporting" color="inherit" wordBreak="break-word">{event.time}</Text>}
      {event.description && <Text as="p" type="supporting" color="inherit" wordBreak="break-word" className="whitespace-pre-wrap">{event.description}</Text>}
    </>}
    {compact && removeButton && <HStack hAlign="end">{removeButton}</HStack>}
  </VStack>;
}
