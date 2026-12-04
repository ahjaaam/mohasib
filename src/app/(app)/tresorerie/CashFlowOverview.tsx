"use client";

import { useState } from "react";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Table } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";

type MonthlyCashFlow = { month: string; incoming: number; outgoing: number; expenses: [string, number][] };
type CurrencyCashFlow = { currency: string; months: MonthlyCashFlow[] };

const periods = [
  { value: "all", label: "Tout l’historique" },
  ...[3, 6, 12].map(months => ({ value: String(months), label: `${months} mois` })),
];
const day = new Intl.DateTimeFormat("fr-MA", { dateStyle: "medium", timeZone: "UTC" });
const money = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CashFlowOverview({ cashFlows, through, start, initialCurrency }: {
  cashFlows: CurrencyCashFlow[];
  through: string;
  start?: string;
  initialCurrency?: string;
}) {
  const [period, setPeriod] = useState("all");
  const [currency, setCurrency] = useState(() =>
    cashFlows.find(flow => flow.currency === initialCurrency)?.currency
      ?? cashFlows.find(flow => flow.currency === "MAD")?.currency
      ?? cashFlows[0]?.currency,
  );
  const selection = cashFlows.find(flow => flow.currency === currency) ?? cashFlows[0];

  if (!selection) return <Text>Aucun encaissement ou décaissement enregistré.</Text>;

  const year = Number(through.slice(0, 4));
  const month = Number(through.slice(5, 7));
  const from = start ? new Date(start) : period === "all"
    ? new Date(`${selection.months[0].month}-01`)
    : new Date(Date.UTC(year, month - Number(period), 1));
  const firstMonth = from.toISOString().slice(0, 7);
  const points = selection.months.filter(point => point.month >= firstMonth);
  const incoming = points.reduce((sum, point) => sum + point.incoming, 0);
  const outgoing = points.reduce((sum, point) => sum + point.outgoing, 0);
  const expenseTotals = new Map<string, number>();
  for (const point of points) {
    for (const [category, amount] of point.expenses) {
      expenseTotals.set(category, (expenseTotals.get(category) ?? 0) + amount);
    }
  }
  const expenses = [...expenseTotals].map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category, "fr"));
  const formatMoney = (cents: number) => `${money.format(cents / 100)} ${selection.currency}`;

  return (
    <VStack gap={3}>
      <HStack gap={3} wrap="wrap" vAlign="end">
        {!start && <Selector label="Période" value={period} onChange={setPeriod} options={periods} />}
        {cashFlows.length > 1 && (
          <Selector label="Devise" value={selection.currency} onChange={setCurrency}
            options={cashFlows.map(flow => ({ value: flow.currency, label: flow.currency }))} />
        )}
      </HStack>
      <VStack gap={1} aria-live="polite">
        <HStack gap={5} wrap="wrap">
          {[
            { label: "Encaissements", amount: incoming },
            { label: "Décaissements", amount: outgoing },
            { label: "Flux net", amount: incoming - outgoing },
          ].map(({ label, amount }) => (
            <VStack key={label} gap={0}>
              <Text type="supporting">{label}</Text>
              <Text type="large" weight="semibold" hasTabularNumbers>{formatMoney(amount)}</Text>
            </VStack>
          ))}
        </HStack>
        <Text type="supporting">Du {day.format(from)} au {day.format(new Date(through))}, hors virements internes identifiés.</Text>
      </VStack>
      <VStack as="section" aria-label="Décaissements par catégorie" gap={2}>
        <Heading level={2}>Décaissements par catégorie</Heading>
        {expenses.length ? <Table data={expenses} idKey="category" columns={[
          { key: "category", header: "Catégorie" },
          { key: "amount", header: "Montant", align: "end", renderCell: row => formatMoney(row.amount) },
          { key: "share", header: "Part", align: "end", renderCell: row => `${Math.round(row.amount / outgoing * 100)} %` },
        ]} /> : <Text>Aucun décaissement sur cette période.</Text>}
      </VStack>
    </VStack>
  );
}
