"use client";

import { createContext, useContext, useRef, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Grid } from "@astryxdesign/core/Grid";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Popover } from "@astryxdesign/core/Popover";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { Pencil } from "lucide-react";
import { saveOverviewPreferences } from "./overview-actions";
import {
  overviewCards, overviewPeriods, parseOverviewRange,
  type OverviewCard, type OverviewPeriod, type OverviewPreferences, type OverviewRange,
} from "./overview-preferences";

const DashboardPeriodContext = createContext(0);

export function useDashboardPeriodIndex() {
  return useContext(DashboardPeriodContext);
}

function DateFields({ range, onChange, today }: { range: OverviewRange; onChange: (range: OverviewRange) => void; today: string }) {
  return (
    <HStack gap={3} wrap="wrap">
      <VStack as="label" gap={1}>
        <Text type="label">Du</Text>
        <input className="input" type="date" required max={range.end || today} value={range.start}
          onChange={event => onChange({ ...range, start: event.target.value })} />
      </VStack>
      <VStack as="label" gap={1}>
        <Text type="label">Au</Text>
        <input className="input" type="date" required min={range.start || undefined} max={today} value={range.end}
          onChange={event => onChange({ ...range, end: event.target.value })} />
      </VStack>
    </HStack>
  );
}

const dateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "short", timeZone: "UTC" });

export default function DashboardCardSlider({ cards, initialPeriod, currentRange, preferences, today }: {
  cards: Partial<Record<OverviewCard, ReactNode>>;
  initialPeriod: OverviewPeriod;
  currentRange: OverviewRange | null;
  preferences: OverviewPreferences;
  today: string;
}) {
  const [period, setPeriod] = useState(initialPeriod);
  const [saved, setSaved] = useState(preferences);
  const [draft, setDraft] = useState(preferences);
  const [range, setRange] = useState(currentRange ?? preferences.range ?? { start: today.slice(0, 8) + "01", end: today });
  const [popover, setPopover] = useState<"dates" | "preferences" | null>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const customPeriodRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  function periodHref(value: OverviewPeriod, dates?: OverviewRange) {
    const next = new URLSearchParams(search.toString());
    next.set("periode", value);
    next.delete("du");
    next.delete("au");
    if (dates) {
      next.set("du", dates.start);
      next.set("au", dates.end);
    }
    return `${pathname}?${next}`;
  }

  function selectPeriod(value: OverviewPeriod) {
    setPeriod(value);
    window.history.replaceState(null, "", periodHref(value));
  }

  function openCustomPeriod() {
    setError("");
    setPopover("dates");
  }

  function applyCustom() {
    const dates = parseOverviewRange(range.start, range.end, today);
    if (!dates) {
      setError("Choisissez une période valide de 366 jours maximum.");
      return;
    }
    setPopover(null);
    if (dates.start === currentRange?.start && dates.end === currentRange?.end) {
      setPeriod("custom");
      window.history.replaceState(null, "", periodHref("custom", dates));
      return;
    }
    startTransition(() => router.replace(periodHref("custom", dates), { scroll: false }));
  }

  function save() {
    if (draft.period === "custom" && !parseOverviewRange(draft.range?.start, draft.range?.end, today)) {
      setError("Choisissez une période valide de 366 jours maximum.");
      return;
    }
    startTransition(async () => {
      try {
        const next = await saveOverviewPreferences(draft);
        setSaved(next);
        setPopover(null);
      } catch {
        setError("Impossible d’enregistrer vos préférences. Réessayez.");
      }
    });
  }

  const periodIndex = overviewPeriods.findIndex(option => option.id === period);
  const availableCards = (Object.keys(overviewCards) as OverviewCard[]).filter(id => cards[id]);
  const visibleCards = availableCards.filter(id => saved.cards.includes(id));
  const showCashAndReceivables = visibleCards.includes("cash") && visibleCards.includes("receivables");
  const primaryCount = showCashAndReceivables ? visibleCards.indexOf("receivables") : 3;
  const primaryCards = visibleCards.slice(0, primaryCount);
  const cashAndReceivables = showCashAndReceivables ? visibleCards.slice(primaryCount, primaryCount + 2) : [];
  const remainingCards = visibleCards.slice(primaryCount + cashAndReceivables.length);
  const cardRows = [
    { key: "primary", ids: primaryCards, minWidth: 280, max: 3 },
    { key: "cash-and-receivables", ids: cashAndReceivables, minWidth: 360, max: 2 },
    { key: "remaining", ids: remainingCards, minWidth: 360, max: 2 },
  ];

  return (
    <VStack as="section" id="vue-ensemble" gap={4} className="min-w-0" aria-label="Vue d’ensemble financière">
      <HStack gap={3} vAlign="center" wrap="wrap">
        <SegmentedControl label="Période de l’aperçu" value={period} size="sm" isDisabled={pending}
          onChange={value => {
            if (value === "custom") {
              openCustomPeriod();
            } else {
              selectPeriod(value as OverviewPeriod);
            }
          }}>
          {overviewPeriods.map(option => (
            option.id === "custom" ? (
              <SegmentedControlItem key={option.id} ref={customPeriodRef} value={option.id} label={option.label}
                onClick={event => {
                  event.preventDefault();
                  openCustomPeriod();
                }} />
            ) : (
              <SegmentedControlItem key={option.id} value={option.id} label={option.label} />
            )
          ))}
        </SegmentedControl>
        <Popover anchorRef={customPeriodRef} label="Période personnalisée" isOpen={popover === "dates"}
          onOpenChange={open => {
            if (open) setError("");
            setPopover(current => open ? "dates" : current === "dates" ? null : current);
          }}
          content={
            <VStack as="form" gap={3} onSubmit={event => { event.preventDefault(); applyCustom(); }}>
              <Text weight="semibold">Période personnalisée</Text>
              <DateFields range={range} onChange={setRange} today={today} />
              {error && <Text role="alert" type="supporting">{error}</Text>}
              <HStack hAlign="end">
                <Button type="submit" variant="primary" label="Appliquer" isLoading={pending} />
              </HStack>
            </VStack>
          }
        />
        <HStack className="ms-auto">
          <Button label="Modifier l’aperçu" icon={<Icon icon={Pencil} size="xsm" />} variant="ghost" size="sm"
            className="!px-2 !text-xs" aria-haspopup="dialog" isDisabled={pending}
            onClick={() => {
              setError("");
              setDraft(saved);
              setPopover("preferences");
            }} />
          <Dialog isOpen={popover === "preferences"} purpose="form" width="28rem"
            maxHeight="85dvh" onOpenChange={open => { if (!open) setPopover(null); }}>
            <VStack gap={4}>
              <DialogHeader title="Modifier l’aperçu" />
              <VStack as="form" gap={4} onSubmit={event => { event.preventDefault(); save(); }}>
                <VStack as="label" gap={1}>
                  <Text type="label">Période par défaut</Text>
                  <select className="input" value={draft.period} disabled={pending} onChange={event => setDraft({
                    ...draft, period: event.target.value as OverviewPeriod, range: draft.range ?? range,
                  })}>
                    {overviewPeriods.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </VStack>
                {draft.period === "custom" && draft.range &&
                  <DateFields range={draft.range} onChange={dates => setDraft({ ...draft, range: dates })} today={today} />}
                <VStack as="fieldset" gap={3}>
                  <legend className="mb-2 text-sm font-medium text-astryx-text">Cartes affichées</legend>
                  {availableCards.map(id => (
                    <Switch key={id} label={overviewCards[id]} labelPosition="start" labelSpacing="spread"
                      width="100%" size="sm" isDisabled={pending} value={draft.cards.includes(id)}
                      onChange={checked => setDraft(current => ({
                        ...current,
                        cards: checked ? [...current.cards, id] : current.cards.filter(card => card !== id),
                      }))} />
                  ))}
                </VStack>
                {error && <Text role="alert" type="supporting">{error}</Text>}
                <HStack gap={2} hAlign="end" wrap="wrap">
                  <Button type="button" variant="secondary" label="Annuler" onClick={() => setPopover(null)} isDisabled={pending} />
                  <Button type="submit" variant="primary" label="Enregistrer" isLoading={pending} />
                </HStack>
              </VStack>
            </VStack>
          </Dialog>
        </HStack>
      </HStack>
      {period === "custom" && currentRange && (
        <Text type="supporting">
          Du {dateFormat.format(new Date(currentRange.start))} au {dateFormat.format(new Date(currentRange.end))}
        </Text>
      )}
      <DashboardPeriodContext.Provider value={periodIndex}>
        {visibleCards.length > 0 ? (
          <VStack role="group" aria-label="Cartes financières" gap={4}>
            {cardRows.filter(row => row.ids.length > 0).map(({ key, ids, minWidth, max }) => (
              <Grid key={key} columns={{ minWidth, max, repeat: "fit" }} gap={4}>
                {ids.map(id => <VStack key={id} className="min-w-0">{cards[id]}</VStack>)}
              </Grid>
            ))}
          </VStack>
        ) : (
          <Text type="supporting">Aucune carte affichée. Utilisez « Modifier l’aperçu » pour en ajouter.</Text>
        )}
      </DashboardPeriodContext.Provider>
    </VStack>
  );
}
