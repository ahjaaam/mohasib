"use client";

import { useId } from "react";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Bar, BarChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCurrency } from "@/lib/utils";
import { useDashboardPeriodIndex } from "./DashboardCardSlider";

const SHORT_MONTH = new Intl.DateTimeFormat("fr-MA", { month: "short", timeZone: "UTC" });
const MONTH_AND_YEAR = new Intl.DateTimeFormat("fr-MA", { month: "long", year: "numeric", timeZone: "UTC" });
const FULL_DATE = new Intl.DateTimeFormat("fr-MA", { dateStyle: "long", timeZone: "UTC" });
const SHARE = new Intl.NumberFormat("fr-MA", { style: "percent", maximumFractionDigits: 1 });

type RevenueView = {
  title: string;
  daily: boolean;
  points: { date: string; cents: number }[];
  amountParts: Intl.NumberFormatPart[];
  comparison: { revenue: number; drift: number; documents: number; foreignDocuments: number; ledgerRows: number };
  asOf: string;
};

function formatMad(cents: number) {
  return formatCurrency(cents / 100);
}

export default function RevenueChart({ views }: { views: RevenueView[] }) {
  const periodIndex = useDashboardPeriodIndex();
  const summaryId = useId();
  const view = views[periodIndex];
  const formatPeriod = (date: string) => (view.daily ? FULL_DATE : MONTH_AND_YEAR).format(new Date(date));
  const values = view.points.map(point => point.cents);
  const minimum = Math.min(0, ...values);
  const maximum = Math.max(0, ...values);
  const hasAmounts = minimum !== maximum;
  const peak = view.points.find(point => point.cents === maximum);
  const total = values.reduce((sum, cents) => sum + cents, 0);
  const insight = peak && maximum > 0 && minimum === 0
    ? `${SHARE.format(peak.cents / total)} du total HT facturé ${view.daily ? "le" : "en"} ${formatPeriod(peak.date)}.`
    : "Montants hors taxes, regroupés par date d’émission.";

  return (
    <>
      <VStack gap={0.5} aria-live="polite">
        <Text as="p" type="large" weight="semibold" hasTabularNumbers>{view.amountParts.map(part => part.value).join("")} MAD</Text>
        <Text as="p" type="supporting">{insight}</Text>
        <Text as="p" type="supporting">Chiffre d’affaires comptable : {formatCurrency(view.comparison.revenue)}</Text>
        <Text as="p" type="supporting">Écart facturation – comptabilité : {formatCurrency(view.comparison.drift)}</Text>
        <Text as="p" type="supporting">
          {view.comparison.documents} document(s) · {view.comparison.ledgerRows} écriture(s) · arrêté au {new Intl.DateTimeFormat("fr-MA", {
            dateStyle: "short", timeStyle: "short", timeZone: "Africa/Casablanca",
          }).format(new Date(view.asOf))}
        </Text>
        {view.comparison.foreignDocuments > 0 && (
          <Text as="p" type="supporting">{view.comparison.foreignDocuments} document(s) en devise exclus.</Text>
        )}
      </VStack>
      {!hasAmounts ? (
        <VStack className="mt-auto min-h-36" vAlign="center" paddingBlockStart={2} aria-live="polite">
          <EmptyState
            title="Aucun montant facturé sur cette période"
            description="Sélectionnez une autre période pour consulter votre historique."
            isCompact
          />
        </VStack>
      ) : (
        <figure className="min-w-0" aria-label={`Montant facturé HT · ${view.title}`} aria-describedby={summaryId}>
          <ResponsiveContainer width="100%" height={136} minWidth={0}>
            <BarChart key={view.title} data={view.points} barCategoryGap="18%" margin={{ top: 5, right: 2, bottom: 0, left: 2 }} accessibilityLayer>
              <XAxis
                dataKey="date"
                tickFormatter={(date: string) => view.daily ? String(new Date(date).getUTCDate()) : SHORT_MONTH.format(new Date(date))}
                interval="preserveStartEnd"
                minTickGap={10}
                axisLine={false}
                tickLine={false}
                height={20}
                tick={{ fill: "var(--muted)", fontSize: 11 }}
              />
              <YAxis domain={[minimum, maximum]} hide />
              <ReferenceLine y={0} stroke="var(--border)" />
              {view.points.filter(point => point.cents === 0).map(({ date }) => (
                <ReferenceDot key={date} x={date} y={0} r={2} fill="var(--muted)" stroke="none" />
              ))}
              <Tooltip
                cursor={{ fill: "var(--gold)", fillOpacity: 0.12 }}
                labelFormatter={formatPeriod}
                formatter={(cents: number) => [formatMad(cents), "Facturé HT"]}
                wrapperClassName="text-xs"
                itemStyle={{ color: "var(--theme-text, var(--navy))" }}
                contentStyle={{ backgroundColor: "var(--cream)", borderColor: "var(--border)", borderRadius: "var(--radius-compact)" }}
              />
              <Bar
                dataKey="cents"
                maxBarSize={48}
                fill="var(--gold)"
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
          <figcaption id={summaryId} className="sr-only">
            {view.points.map(({ date, cents }) => `${formatPeriod(date)} : ${formatMad(cents)}`).join(" · ")}
          </figcaption>
        </figure>
      )}
    </>
  );
}
