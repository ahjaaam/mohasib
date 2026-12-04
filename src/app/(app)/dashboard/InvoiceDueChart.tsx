"use client";

import { VStack } from "@astryxdesign/core/VStack";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DashboardInvoiceBalance } from "@/lib/dashboard-invoice-balances";
import { formatCurrency } from "@/lib/utils";

const compact = new Intl.NumberFormat("fr-MA", { notation: "compact" });

export default function InvoiceDueChart({ buckets, currency }: Pick<DashboardInvoiceBalance, "buckets" | "currency">) {
  const formatAmount = (cents: number) => formatCurrency(cents / 100, currency);
  return (
    <VStack as="figure" aria-label="Échéances par semaine">
      <VStack className="h-44 min-w-0">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={buckets} accessibilityLayer margin={{ top: 4, right: 4, left: 0, bottom: 4 }}>
            <CartesianGrid vertical={false} stroke="var(--color-border)" />
            <XAxis dataKey="label" interval={0} axisLine={false} tickLine={false}
              tick={{ fill: "var(--color-text-secondary)", fontSize: 10 }} />
            <YAxis width={30} axisLine={false} tickLine={false} allowDecimals={false}
              tickFormatter={(amount: number) => compact.format(amount / 100)}
              tick={{ fill: "var(--color-text-secondary)", fontSize: 10 }} />
            <Tooltip cursor={{ fill: "var(--color-overlay-hover)" }}
              contentStyle={{ backgroundColor: "var(--color-background-card)", borderColor: "var(--color-border)" }}
              labelStyle={{ color: "var(--color-text-primary)" }}
              formatter={(amount: number) => [formatAmount(amount), "Solde restant"]} />
            <Bar dataKey="amount" radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {buckets.map(({ label }, index) => (
                <Cell key={label} fill={index === 0 ? "var(--color-text-secondary)" : "var(--color-accent-muted)"}
                  stroke={index === 0 ? "var(--color-text-secondary)" : "var(--color-text-accent)"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </VStack>
      <figcaption className="sr-only">{buckets.map(bucket => `${bucket.label}, ${formatAmount(bucket.amount)}`).join(" · ")}</figcaption>
    </VStack>
  );
}
