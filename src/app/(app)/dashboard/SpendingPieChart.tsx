"use client";

import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Cell, Pie, PieChart, ResponsiveContainer, Text as ChartText, Tooltip, type PieLabelRenderProps } from "recharts";
import { formatCurrency } from "@/lib/utils";

const sliceColors = [
  { fill: "var(--deep-twilight)", text: "var(--color-button-on-primary)", dot: "bg-[var(--deep-twilight)]" },
  { fill: "var(--bright-teal-blue)", text: "var(--color-button-on-primary)", dot: "bg-[var(--bright-teal-blue)]" },
  { fill: "var(--turquoise-surf)", text: "var(--color-workspace-navigation)", dot: "bg-[var(--turquoise-surf)]" },
  { fill: "var(--frosted-blue)", text: "var(--deep-twilight)", dot: "bg-[var(--frosted-blue)]" },
  { fill: "var(--light-cyan)", text: "var(--deep-twilight)", dot: "bg-[var(--light-cyan)]" },
];
const percentFormat = new Intl.NumberFormat("fr-MA", { style: "percent", maximumFractionDigits: 1 });

function getSliceColor(index: number) {
  // Keep the first color unique so the last sector stays distinct at the seam.
  return sliceColors[index] ?? sliceColors[1 + (index - sliceColors.length) % (sliceColors.length - 1)];
}

function formatShare(share: number) {
  return share > 0 && share < 0.001 ? `< ${percentFormat.format(0.001)}` : percentFormat.format(share);
}

function renderShare({ cx, cy, outerRadius, midAngle, percent, index }: PieLabelRenderProps) {
  if (percent === undefined || percent < 0.09) return null;

  const angle = -midAngle * Math.PI / 180;
  const distance = percent === 1 ? 0 : Number(outerRadius) * 0.72;

  return (
    <ChartText x={Number(cx) + Math.cos(angle) * distance} y={Number(cy) + Math.sin(angle) * distance}
      textAnchor="middle" verticalAnchor="middle" pointerEvents="none"
      fill={getSliceColor(index ?? 0).text} fontSize="var(--font-size-xs)" fontWeight="var(--font-weight-semibold)">
      {formatShare(percent)}
    </ChartText>
  );
}

export default function SpendingPieChart({ categories, currency, total }: {
  categories: { label: string; amount: number }[];
  currency: string;
  total: number;
}) {
  return (
    <VStack as="figure" aria-label={`Répartition des dépenses en ${currency}`} gap={2}>
      <VStack className="h-52 min-w-0" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <PieChart>
            <Pie data={categories} dataKey="amount" nameKey="label" startAngle={90} endAngle={-270}
              outerRadius="95%" stroke="var(--color-background-card)" rootTabIndex={-1} isAnimationActive={false}
              label={renderShare} labelLine={false}>
              {categories.map(({ label }, index) => <Cell key={`${label}-${index}`} fill={getSliceColor(index).fill} />)}
            </Pie>
            <Tooltip
              contentStyle={{ backgroundColor: "var(--color-background-card)", borderColor: "var(--color-border)" }}
              itemStyle={{ color: "var(--color-text-primary)" }}
              formatter={(amount: number, label: string) => [`${formatShare(amount / total)} · ${formatCurrency(amount, currency)}`, label]}
            />
          </PieChart>
        </ResponsiveContainer>
      </VStack>
      <VStack as="figcaption">
        <Text className="sr-only">Total des dépenses · {formatCurrency(total, currency)}.</Text>
        <HStack as="ul" role="list" dir="ltr" hAlign="start" wrap="wrap" gap={2}>
          {categories.map(({ label, amount }, index) => (
            <HStack as="li" key={`${label}-${index}`} className="max-w-full" gap={1.5} vAlign="center">
              <VStack aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${getSliceColor(index).dot}`} />
              <Text type="supporting" className="min-w-0 break-words">
                {label}
                <Text className="sr-only"> · {formatShare(amount / total)} · {formatCurrency(amount, currency)}.</Text>
              </Text>
            </HStack>
          ))}
        </HStack>
      </VStack>
    </VStack>
  );
}
