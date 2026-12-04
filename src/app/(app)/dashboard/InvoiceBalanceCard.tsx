"use client";

import type { ReactNode } from "react";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import type { DashboardInvoiceBalance } from "@/lib/dashboard-invoice-balances";
import { formatCurrency } from "@/lib/utils";
import InvoiceDueChart from "./InvoiceDueChart";
import DashboardCard from "./DashboardCard";
import { useDashboardPeriodIndex } from "./DashboardCardSlider";

const queueLabels = { draft: "Brouillons", review: "À traiter", approval: "En attente d’approbation" } as const;

export default function InvoiceBalanceCard({ title, views, queueStatuses, queueUnavailable, footer, status }: {
  title: string;
  views: (DashboardInvoiceBalance[] | null)[];
  queueStatuses: (keyof DashboardInvoiceBalance["queue"])[];
  queueUnavailable?: boolean;
  footer: ReactNode;
  status?: string;
}) {
  const balances = views[useDashboardPeriodIndex()];
  return (
    <DashboardCard title={title} footer={footer}
      subtitle={<Text type="supporting">Soldes actuels des factures de la période</Text>}>
      {balances ? balances.map(balance => {
        const amount = (cents: number) => formatCurrency(cents / 100, balance.currency);
        return (
          <VStack key={balance.currency} gap={3}>
            {balances.length > 1 && <Heading level={5} accessibilityLevel={3}>{balance.currency}</Heading>}
            <HStack gap={4} wrap="wrap" hAlign="between">
              <VStack gap={0.5}>
                <Text type="large" weight="semibold" hasTabularNumbers>{amount(balance.amount)}</Text>
                <Text type="supporting">{balance.count} en attente de règlement</Text>
              </VStack>
              <VStack gap={0.5}>
                <Text type="large" weight="semibold" hasTabularNumbers>{amount(balance.buckets[0].amount)}</Text>
                <Text type="supporting" color={balance.overdueCount ? "accent" : "secondary"}>{balance.overdueCount} en retard</Text>
              </VStack>
            </HStack>
            <InvoiceDueChart buckets={balance.buckets} currency={balance.currency} />
            <Divider />
            {balance.undated > 0 && (
              <HStack gap={2} hAlign="between" wrap="wrap">
                <Text type="supporting">Sans date d’échéance</Text>
                <Text hasTabularNumbers>{amount(balance.undated)}</Text>
              </HStack>
            )}
            {queueUnavailable ? <Text type="supporting">Brouillons indisponibles.</Text> : queueStatuses.map(stage => (
              <HStack key={stage} gap={2} hAlign="between" wrap="wrap">
                <Text type="supporting">{queueLabels[stage]} ({balance.queue[stage].count})</Text>
                <Text hasTabularNumbers>{amount(balance.queue[stage].amount)}</Text>
              </HStack>
            ))}
          </VStack>
        );
      }) : <Text type="supporting" role="status">{status ?? "Soldes indisponibles."}</Text>}
      {balances && status && <Text type="supporting">{status}</Text>}
    </DashboardCard>
  );
}
