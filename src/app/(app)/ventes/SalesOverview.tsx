"use client";

import Link from "next/link";
import { useState } from "react";
import { ChartNoAxesCombined, Plus, Wallet } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { Grid } from "@astryxdesign/core/Grid";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, Layout, LayoutContent, VStack } from "@astryxdesign/core/Layout";
import { Pagination } from "@astryxdesign/core/Pagination";
import { Table, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ROUTES } from "@/lib/routes";

export type SummaryMetric = {
  label: string;
  count?: number;
  amounts?: { value: number; currency: string }[] | null;
  alert?: boolean;
};

type CustomerBalance = { name: string; due: number; overdue: number; id: string };
type DuePeriod = { label: string; due: number; overdue: number };
type PaidInvoice = {
  id: string;
  number: string;
  customer: string;
  total: number;
  received: number;
  remaining: number;
  lastPaymentDate: string | null;
};
export type SalesBalances = {
  thisWeek: number;
  nextWeek: number;
  periods: DuePeriod[];
  customers: CustomerBalance[];
  received: number;
  paidInvoices: PaidInvoice[];
};

const newInvoiceHref = `${ROUTES.FACTURES}?newInvoice=1`;
const textLink = "text-astryx-text underline-offset-4 hover:underline";
const secondaryAction = "workspace-action-outlined inline-flex items-center justify-center rounded-lg";
const moneyFormat = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compactFormat = new Intl.NumberFormat("fr-MA", { notation: "compact", maximumFractionDigits: 1 });
const paymentDateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "short", timeZone: "UTC" });

function money(value: number, currency = "MAD") {
  return `${moneyFormat.format(value)} ${currency}`;
}

function SummaryStrip({ metrics }: { metrics: SummaryMetric[] }) {
  return (
    <Card padding={0}>
      <Grid columns={{ minWidth: 160, max: 4, repeat: "fit" }} gap={0}>
        {metrics.map(({ label, count, amounts, alert }) => (
          <VStack key={label} paddingInline={4} paddingBlock={3} gap={0.5} className="min-w-0 border-astryx-border sm:border-e sm:last:border-e-0">
            <Text type="supporting" color="secondary" className={alert ? "!text-calendar-red-text" : undefined}>
              {label}{count !== undefined && ` (${count})`}
            </Text>
            {(amounts?.length ? amounts : amounts ? [{ value: 0, currency: "MAD" }] : []).map(({ value, currency }) => (
              <Text key={currency} type="large" weight="semibold" hasTabularNumbers>{money(value, currency)}</Text>
            ))}
            {!amounts && <Text type="large" color="secondary">—</Text>}
          </VStack>
        ))}
      </Grid>
    </Card>
  );
}

const customerColumns: TableColumn<CustomerBalance>[] = [
  { key: "name", header: "Client", width: proportional(1.4, { minWidth: 70 }), renderCell: row => <Text maxLines={1}>{row.name}</Text> },
  { key: "due", header: "Solde", width: proportional(1, { minWidth: 72 }), align: "end", renderCell: row => moneyFormat.format(row.due) },
  { key: "overdue", header: "En retard", width: proportional(1, { minWidth: 78 }), align: "end", renderCell: row => (
    <Text type="supporting" hasTabularNumbers className={row.overdue > 0 ? "!text-calendar-red-text" : undefined}>
      {moneyFormat.format(row.overdue)}
    </Text>
  ) },
];

const paidInvoiceColumns: TableColumn<PaidInvoice>[] = [
  {
    key: "number",
    header: "Facture",
    width: proportional(1.2, { minWidth: 106 }),
    renderCell: invoice => (
      <VStack gap={0.5}>
        <Link href={ROUTES.FACTURE_DETAIL(invoice.id)} className={`${textLink} font-semibold`}>
          {invoice.number}
        </Link>
        <Text type="supporting" color="secondary" maxLines={1}>{invoice.customer}</Text>
        <Text type="supporting" color="secondary" hasTabularNumbers>Total {money(invoice.total)}</Text>
      </VStack>
    ),
  },
  {
    key: "received",
    header: "Encaissé",
    width: proportional(1, { minWidth: 108 }),
    align: "end",
    renderCell: invoice => (
      <VStack gap={0.5} hAlign="end">
        <Text type="label" hasTabularNumbers>{money(invoice.received)}</Text>
        {invoice.lastPaymentDate && (
          <Text type="supporting" color="secondary">
            {paymentDateFormat.format(new Date(`${invoice.lastPaymentDate}T00:00:00Z`))}
          </Text>
        )}
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {invoice.remaining > 0 ? `Reste ${money(invoice.remaining)}` : "Soldée"}
        </Text>
      </VStack>
    ),
  },
];

function ReceivedPayments({ balances }: { balances: SalesBalances }) {
  const [page, setPage] = useState(1);
  const pageSize = 4;
  const invoices = balances.paidInvoices;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(invoices.length / pageSize)));
  const offset = (currentPage - 1) * pageSize;

  return (
    <>
      <VStack gap={0.5}>
        <Text type="supporting" color="secondary">Total des règlements confirmés</Text>
        <Text type="large" weight="semibold" hasTabularNumbers>{money(balances.received)}</Text>
        <Text type="supporting" color="secondary">Factures avec règlement · {invoices.length}</Text>
      </VStack>
      {invoices.length > 0 ? (
        <Table columns={paidInvoiceColumns} data={invoices.slice(offset, offset + pageSize)}
          idKey="id" density="compact" dividers="rows" />
      ) : <Text type="supporting" color="secondary">Aucun règlement confirmé.</Text>}
      {invoices.length > pageSize && (
        <Pagination page={currentPage} onChange={setPage} totalItems={invoices.length}
          pageSize={pageSize} variant="compact" size="sm" label="Pagination des factures encaissées" />
      )}
    </>
  );
}

function DueChart({ periods }: { periods: DuePeriod[] }) {
  const hasAmounts = periods.some(period => period.due > 0 || period.overdue > 0);
  return (
    <VStack gap={2}>
      <HStack gap={3} wrap="wrap">
        <HStack gap={1} vAlign="center">
          <Icon icon="stop" color="accent" size="xsm" />
          <Text type="supporting" color="secondary">À échoir (MAD)</Text>
        </HStack>
        <HStack gap={1} vAlign="center">
          <Icon icon="stop" color="error" size="xsm" />
          <Text type="supporting" color="secondary">En retard</Text>
        </HStack>
      </HStack>
      {hasAmounts ? (
        <VStack className="h-56 min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart data={periods} accessibilityLayer margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} interval={0} tick={{ fill: "var(--color-text-secondary)", fontSize: "0.65rem" }} />
              <YAxis axisLine={false} tickLine={false} width={35} tickFormatter={value => compactFormat.format(value)} tick={{ fill: "var(--color-text-secondary)", fontSize: "0.65rem" }} />
              <Tooltip formatter={(value: number) => money(value)} cursor={false}
                content={({ active, label, payload }) => active && payload?.length ? (
                  <Card padding={2}>
                    <Text type="label">{label}</Text>
                    {payload.map(entry => (
                      <Text key={entry.dataKey} type="supporting">{entry.name} · {money(Number(entry.value))}</Text>
                    ))}
                  </Card>
                ) : null} />
              <Bar dataKey="overdue" name="En retard" stackId="balance" fill="var(--color-text-red)" maxBarSize={36} isAnimationActive={false} />
              <Bar dataKey="due" name="À échoir" stackId="balance" fill="var(--color-text-accent)" maxBarSize={36} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </VStack>
      ) : (
        <VStack className="h-56 rounded-lg border border-dashed border-astryx-border" hAlign="center" vAlign="center">
          <Text type="supporting" color="secondary" justify="center">Aucune échéance à afficher</Text>
        </VStack>
      )}
    </VStack>
  );
}

export default function SalesOverview({
  invoiceMetrics, quoteMetrics, balances, receivablesMessage, documentsUnavailable, canCreate,
}: {
  invoiceMetrics: SummaryMetric[];
  quoteMetrics: SummaryMetric[];
  balances: SalesBalances | null;
  receivablesMessage?: string;
  documentsUnavailable: boolean;
  canCreate: boolean;
}) {
  return (
    <Layout content={
      <LayoutContent padding={0} isScrollable={false}>
        <VStack gap={6}>
          <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
            <HStack gap={3} vAlign="center">
              <HStack hAlign="center" vAlign="center" className="page-title-icon size-9 shrink-0">
                <Icon icon={ChartNoAxesCombined} />
              </HStack>
              <Heading level={1} className="!text-lg !font-medium">Aperçu des ventes</Heading>
            </HStack>
            {canCreate && (
              <Link href={newInvoiceHref} scroll={false} className="workspace-action-filled inline-flex items-center justify-center rounded-lg">
                <Icon icon={Plus} size="sm" />
                Nouvelle facture
              </Link>
            )}
          </HStack>

          {documentsUnavailable && <Banner status="warning" title="Les brouillons et devis sont temporairement indisponibles." />}

          <VStack as="section" aria-label="Totaux des factures">
            <SummaryStrip metrics={invoiceMetrics} />
          </VStack>

          <Grid columns={{ minWidth: 230, max: 3, repeat: "fit" }} gap={4}>
            <Card padding={4}>
              <VStack gap={3}>
                <HStack vAlign="center" hAlign="between" gap={2}>
                  <Heading level={2} className="!text-base">Paiements reçus</Heading>
                  <Icon icon={Wallet} size="sm" color="secondary" />
                </HStack>
                {balances ? (
                  <ReceivedPayments balances={balances} />
                ) : <Text type="supporting" color="secondary">Soldes indisponibles</Text>}
              </VStack>
            </Card>

            <Card padding={4}>
              <VStack gap={4} className="h-full min-w-0">
                <Heading level={2} className="!text-base">Échéances clients</Heading>
                {balances ? (
                  <>
                    <HStack gap={3} className="items-stretch">
                      <VStack gap={0.5} className="flex-1">
                        <Text type="supporting" color="secondary">Cette semaine</Text>
                        <Text weight="semibold" hasTabularNumbers>{money(balances.thisWeek)}</Text>
                      </VStack>
                      <Divider orientation="vertical" />
                      <VStack gap={0.5} className="flex-1">
                        <Text type="supporting" color="secondary">Semaine prochaine</Text>
                        <Text weight="semibold" hasTabularNumbers>{money(balances.nextWeek)}</Text>
                      </VStack>
                    </HStack>
                    <DueChart periods={balances.periods} />
                  </>
                ) : <Text type="supporting" color="secondary">{receivablesMessage}</Text>}
                <HStack className="mt-auto" paddingBlockStart={1}>
                  <Link href={ROUTES.FACTURES} className={secondaryAction}>Voir les factures</Link>
                </HStack>
              </VStack>
            </Card>

            <Card padding={4}>
              <VStack gap={4} className="h-full min-w-0">
                <VStack gap={0.5}>
                  <Heading level={2} className="!text-base">Principales créances clients</Heading>
                  {balances && <Text type="supporting" color="secondary">Soldes en MAD</Text>}
                </VStack>
                {balances?.customers.length ? (
                  <Table columns={customerColumns} data={balances.customers} idKey="id" density="compact" dividers="rows" />
                ) : (
                  <Text type="supporting" color="secondary">{balances ? "Aucune créance client en cours." : "Soldes indisponibles"}</Text>
                )}
                {balances && (
                  <HStack className="mt-auto" paddingBlockStart={1}>
                    <Link href={ROUTES.RECOUVREMENT} className={secondaryAction}>Voir le recouvrement</Link>
                  </HStack>
                )}
              </VStack>
            </Card>
          </Grid>

          <VStack as="section" aria-labelledby="sales-quotes" gap={3}>
            <HStack vAlign="center" gap={4} wrap="wrap">
              <Heading id="sales-quotes" level={2} className="!text-base">Devis</Heading>
              <Link href="/devis" className={`${textLink} text-sm`}>Voir tous les devis</Link>
            </HStack>
            <SummaryStrip metrics={quoteMetrics} />
          </VStack>
        </VStack>
      </LayoutContent>
    } />
  );
}
