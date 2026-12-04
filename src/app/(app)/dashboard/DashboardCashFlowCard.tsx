"use client";

import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CashFlowSeries } from "@/lib/dashboard-cash-flow";
import { addFinancialDays } from "@/lib/finance/period";
import { ROUTES } from "@/lib/routes";
import DashboardCard from "./DashboardCard";
import { useDashboardPeriodIndex } from "./DashboardCardSlider";
import { overviewCards } from "./overview-preferences";

type CashFlowView = {
  start: string;
  end: string;
  daily: boolean;
  series: CashFlowSeries[] | null;
};

const dateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "medium", timeZone: "UTC" });
const monthFormat = new Intl.DateTimeFormat("fr-MA", { month: "short", timeZone: "UTC" });
const fullMonthFormat = new Intl.DateTimeFormat("fr-MA", { month: "long", year: "numeric", timeZone: "UTC" });
const amountFormat = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compactAmount = new Intl.NumberFormat("fr-MA", { notation: "compact", maximumFractionDigits: 1 });
const axisTick = { fill: "var(--color-text-secondary)", fontSize: "var(--font-size-xs)" };

function formatAmount(cents: number, currency: string) {
  return `${amountFormat.format(cents / 100)} ${currency}`;
}

function CashFlowChart({ flow, daily }: { flow: CashFlowSeries; daily: boolean }) {
  const { currency, points } = flow;
  return (
    <VStack as="figure" aria-label={`Encaissements et décaissements en ${currency}`} gap={1}>
      <VStack className="revenue-expense-chart h-44 min-w-0">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={points} barCategoryGap="20%" barGap={2}
            margin={{ top: 8, right: 0, bottom: 0, left: 0 }} accessibilityLayer>
            <CartesianGrid vertical={false} stroke="var(--color-border)" />
            <XAxis dataKey="date" axisLine={false} tickLine={false} tick={axisTick}
              interval="preserveStartEnd" minTickGap={12}
              tickFormatter={date => daily ? String(new Date(date).getUTCDate()) : monthFormat.format(new Date(date))} />
            <YAxis width={42} domain={[0, "auto"]} axisLine={false} tickLine={false} tick={axisTick}
              tickCount={4} tickFormatter={cents => compactAmount.format(cents / 100)} />
            <Tooltip
              labelFormatter={date => (daily ? dateFormat : fullMonthFormat).format(new Date(date))}
              formatter={(cents: number) => formatAmount(cents, currency)}
              cursor={{ fill: "var(--color-overlay-hover)" }}
              wrapperClassName="text-xs"
              contentStyle={{ backgroundColor: "var(--color-background-card)", borderColor: "var(--color-border)" }}
              labelStyle={{ color: "var(--color-text-primary)" }}
              itemStyle={{ color: "var(--color-text-primary)" }}
            />
            <Bar dataKey="incoming" name="Encaissements" fill="var(--revenue-chart-color)" maxBarSize={28} isAnimationActive={false} />
            <Bar dataKey="outgoing" name="Décaissements" fill="var(--expense-chart-color)" maxBarSize={28} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </VStack>
      <HStack className="revenue-expense-chart" gap={3} hAlign="end" wrap="wrap">
        <HStack gap={1} vAlign="center">
          <VStack className="size-2 rounded-full bg-[var(--revenue-chart-color)]" aria-hidden="true" />
          <Text type="supporting">Encaissements</Text>
        </HStack>
        <HStack gap={1} vAlign="center">
          <VStack className="size-2 rounded-full bg-[var(--expense-chart-color)]" aria-hidden="true" />
          <Text type="supporting">Décaissements</Text>
        </HStack>
      </HStack>
    </VStack>
  );
}

export default function DashboardCashFlowCard({ views, canViewReport }: {
  views: CashFlowView[];
  canViewReport: boolean;
}) {
  const index = useDashboardPeriodIndex();
  const [currency, setCurrency] = useState("MAD");
  const view = views[index];
  if (!view) return null;
  const { start, end, daily, series } = view;
  const flow = series?.find(item => item.currency === currency)
    ?? series?.find(item => item.currency === "MAD")
    ?? series?.[0];
  const reportParams = new URLSearchParams({ from: start, until: addFinancialDays(end, 1) });
  if (flow) reportParams.set("currency", flow.currency);

  return (
    <DashboardCard
      title={overviewCards.cash}
      subtitle={<Text type="supporting">{dateFormat.formatRange(new Date(start), new Date(end))}</Text>}
      footer={<Button href={canViewReport ? `${ROUTES.BANK_CASH_FLOW}?${reportParams}` : ROUTES.TRANSACTIONS}
        variant="secondary" size="sm" label={canViewReport ? "Voir les flux bancaires" : "Voir les mouvements"} />}
    >
      {series === null ? (
        <Text type="supporting" role="status">Mouvements bancaires indisponibles.</Text>
      ) : flow ? (
        <>
          {series.length > 1 && (
            <Selector label="Devise" size="sm" value={flow.currency} onChange={setCurrency}
              options={series.map(item => ({ label: item.currency, value: item.currency }))} />
          )}
          <Grid columns={2} gap={3} aria-live="polite">
            {[
              { label: "Encaissements", cents: flow.incoming },
              { label: "Décaissements", cents: -flow.outgoing },
              { label: "Flux net", cents: flow.incoming - flow.outgoing },
            ].map(({ label, cents }) => (
              <VStack key={label} gap={0}>
                <Text type="supporting">{label}</Text>
                <Text type="large" hasTabularNumbers>{formatAmount(cents, flow.currency)}</Text>
              </VStack>
            ))}
          </Grid>
          <CashFlowChart flow={flow} daily={daily} />
        </>
      ) : (
        <Text type="supporting">Aucun mouvement bancaire sur cette période.</Text>
      )}
    </DashboardCard>
  );
}
