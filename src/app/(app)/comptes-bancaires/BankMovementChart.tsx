"use client";

import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import type { BankMovementDay } from "@/lib/bank-account-workspace";
import { formatBankBalance, formatBankDate } from "../transactions/BankAccountHeader";

const axisDate = new Intl.DateTimeFormat("fr-MA", { day: "numeric", month: "short", timeZone: "UTC" });

export default function BankMovementChart({ data, currency, unavailable }: {
  data?: BankMovementDay[];
  currency: string;
  unavailable: boolean;
}) {
  if (!data?.length) {
    return (
      <HStack className="h-36" hAlign="center" vAlign="center">
        <Text type="supporting">
          {unavailable ? "Mouvements indisponibles." : "Aucun mouvement sur les 30 derniers jours."}
        </Text>
      </HStack>
    );
  }

  const incoming = data.reduce((sum, day) => sum + day.incoming, 0);
  const outgoing = data.reduce((sum, day) => sum + day.outgoing, 0);

  return (
    <figure className="m-0 h-36 min-w-0" aria-label={
      `30 derniers jours. Entrées : ${formatBankBalance(incoming, currency)}. Sorties : ${formatBankBalance(outgoing, currency)}.`
    }>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart data={data} accessibilityLayer barCategoryGap="20%">
          <XAxis dataKey="date" axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={36}
            tick={{ fill: "var(--color-text-secondary)" }}
            tickFormatter={(date: string) => axisDate.format(new Date(date))} />
          <Tooltip labelFormatter={(date: string) => formatBankDate(date)}
            formatter={(value: number, label: string) => [formatBankBalance(value, currency), label]} />
          <Legend />
          <Bar dataKey="incoming" name="Entrées" fill="var(--revenue-chart-color)" isAnimationActive={false} />
          <Bar dataKey="outgoing" name="Sorties" fill="var(--expense-chart-color)" isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </figure>
  );
}
