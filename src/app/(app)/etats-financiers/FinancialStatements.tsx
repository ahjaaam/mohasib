"use client";

import { useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import french from "@astryxdesign/core/locales/fr-FR.generated.js";
import { HStack, Layout, LayoutContent, VStack } from "@astryxdesign/core/Layout";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Table, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import PageHeader from "@/components/PageHeader";
import { csvFile } from "@/lib/chat-business";
import { compteLabel } from "@/lib/cgnc-accounts";
import { centimesNumber, toCentimes } from "@/lib/finance/money";
import { calculateStatements, statementChecks, statementEvidencePageSize, type StatementEvidence, type StatementSnapshot } from "@/lib/finance/statements";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import { ROUTES } from "@/lib/routes";
import { formatCurrency, formatDate } from "@/lib/utils";

type ISODate = NonNullable<ComponentProps<typeof DateInput>["value"]>;
type View = "cpc" | "bilan";
type Statement = ReturnType<typeof calculateStatements>;
type Row = Statement["cpc"][number];
type Account = Statement["accounts"][number];

const statementColumns = (compare: boolean, onAccountGroup: (key: string) => void, activeGroups: Set<string>): TableColumn<Row & { previous?: bigint }>[] => [
  { key: "label", header: "Rubrique", width: proportional(3), renderCell: row =>
    activeGroups.has(row.key)
      ? <Button label={row.label} variant="ghost" size="sm" onClick={() => onAccountGroup(row.key)} />
      : <Text weight={row.key === "net" || row.key === "assets" || row.key === "liabilities" ? "semibold" : undefined}>{row.label}</Text> },
  { key: "amount", header: "Période sélectionnée", align: "end", renderCell: row => money(row.amount) },
  ...(compare ? [
    { key: "previous", header: "Période précédente", align: "end" as const, renderCell: (row: Row & { previous?: bigint }) =>
      row.previous === undefined ? "—" : money(row.previous) },
  ] : []),
];

const evidenceColumns: TableColumn<StatementEvidence>[] = [
  { key: "date", header: "Date", renderCell: row => formatDate(row.date) },
  { key: "journal", header: "Journal" },
  { key: "piece", header: "N° de pièce", renderCell: row => row.piece || "—" },
  { key: "label", header: "Libellé", width: proportional(3), renderCell: row => row.label || "—" },
  { key: "debit", header: "Débit", align: "end", renderCell: row => money(toCentimes(row.debit)) },
  { key: "credit", header: "Crédit", align: "end", renderCell: row => money(toCentimes(row.credit)) },
];

function money(value: bigint) {
  return formatCurrency(centimesNumber(value));
}

function reportHref(view: View, start: string, end: string, account?: string, page = 1) {
  const params = new URLSearchParams({ vue: view, du: start, au: end });
  if (account) params.set("compte", account);
  if (account && page > 1) params.set("page", String(page));
  return `${ROUTES.ETATS_FINANCIERS}?${params}${account ? "#detail-compte" : ""}`;
}

function ReportTable({ title, rows, previous, onAccountGroup, activeGroups }: {
  title: string;
  rows: Row[];
  previous?: Row[];
  onAccountGroup: (key: string) => void;
  activeGroups: Set<string>;
}) {
  const values = new Map(previous?.map(row => [row.key, row.amount]));
  return (
    <VStack as="section" gap={3} aria-label={title} className="min-w-0">
      <Heading level={4} accessibilityLevel={2}>{title}</Heading>
      <Table density="compact" idKey="key" columns={statementColumns(Boolean(previous), onAccountGroup, activeGroups)}
        data={rows.map(row => ({ ...row, previous: values.get(row.key) }))} />
    </VStack>
  );
}

function exportStatement(view: View, start: string, end: string, report: Statement, checks: string[],
  companyName: string | null, previous?: Statement, previousDates?: { start: string; end: string }) {
  const rows = view === "cpc" ? report.cpc : [...report.actif, ...report.passif];
  const previousRows = view === "cpc" ? previous?.cpc : [...(previous?.actif ?? []), ...(previous?.passif ?? [])];
  const previousAmounts = new Map(previousRows?.map(row => [row.key, centimesNumber(row.amount)]));
  const accountRows = report.accounts.map(account => [
    account.code, account.label ?? compteLabel(account.code), centimesNumber(toCentimes(account.debit)),
    centimesNumber(toCentimes(account.credit)), centimesNumber(toCentimes(account.debit) - toCentimes(account.credit)),
  ]);
  const csv = csvFile(["États financiers", view.toUpperCase(), companyName ?? "", start, end, "Provisoire", "MAD"], [
    ...(previousDates ? [["Période comparative", previousDates.start, previousDates.end]] : []),
    ...checks.map(check => ["Contrôle", check]),
    ["Rubrique", "Montant en MAD", ...(previous ? ["Comparatif en MAD"] : [])],
    ...rows.map(row => [row.label, centimesNumber(row.amount), ...(previous ? [previousAmounts.get(row.key)] : [])]),
    [],
    ["Compte", "Libellé", "Débit MAD", "Crédit MAD", "Solde débiteur MAD"],
    ...accountRows,
  ]);
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${view}-provisoire-${start}-${end}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function FinancialStatements({ start, end, today, view, snapshot, selectedAccount, evidencePage, validPeriod }: {
  start: string;
  end: string;
  today: string;
  view: View;
  snapshot: StatementSnapshot | null;
  selectedAccount: string | null;
  evidencePage: number;
  validPeriod: boolean;
}) {
  const router = useRouter();
  const [from, setFrom] = useState<ISODate | undefined>(start as ISODate);
  const [until, setUntil] = useState<ISODate | undefined>(end as ISODate);
  const [accountGroup, setAccountGroup] = useState<string | null>(null);
  const period = snapshot?.current;
  const report = period && calculateStatements(period);
  const previousPeriod = view === "cpc" ? snapshot?.previousCpc : snapshot?.previousBalance;
  const prior = previousPeriod && previousPeriod.accounts.length && !previousPeriod.partialHistory
    ? calculateStatements(previousPeriod) : undefined;
  const previous = prior && !prior.closingEntries && !prior.unmapped.length && prior.ledgerDifference === BigInt(0)
    && previousPeriod?.pendingLines === 0 && (view === "cpc" || previousPeriod.openingLines > 0) ? prior : undefined;
  const checks = period && report ? statementChecks(period, report) : [];
  const targetAccount = report?.accounts.find(row => row.code === selectedAccount);
  const entries = snapshot?.evidence ?? [];
  const evidenceOffset = (evidencePage - 1) * statementEvidencePageSize;
  const hasReport = Boolean(report?.accounts.length && !report.closingEntries);
  const activeGroups = new Set(report?.accounts.flatMap(row => row.group ? [row.group] : []));
  const shownAccounts = report?.accounts.filter(row => !accountGroup || row.group === accountGroup) ?? [];
  const accountGroupLabel = [...(report?.cpc ?? []), ...(report?.actif ?? []), ...(report?.passif ?? [])]
    .find(row => row.key === accountGroup)?.label;

  function showAccountGroup(group: string) {
    setAccountGroup(group);
    const balance = document.getElementById("balance-comptes");
    balance?.focus({ preventScroll: true });
    balance?.scrollIntoView({ block: "start" });
  }
  const accountColumns: TableColumn<Account>[] = [
    { key: "code", header: "Compte", renderCell: row => /^\d{4,20}$/.test(row.code)
      ? <Button variant="ghost" size="sm" label={row.code} href={reportHref(view, start, end, row.code)} />
      : row.code },
    { key: "label", header: "Libellé", width: proportional(3), renderCell: row => row.label || compteLabel(row.code) },
    { key: "debit", header: "Débit", align: "end", renderCell: row => money(toCentimes(row.debit)) },
    { key: "credit", header: "Crédit", align: "end", renderCell: row => money(toCentimes(row.credit)) },
    { key: "amount", header: "Solde (D − C)", align: "end", renderCell: row => money(toCentimes(row.debit) - toCentimes(row.credit)) },
  ];

  return (
    <InternationalizationProvider locale="fr-MA" messages={{ fr: french }}>
      <Layout height="fill" contentWidth={960} content={
        <LayoutContent padding={0}>
          <VStack padding={4} gap={8}>
            <VStack gap={6} paddingBlockEnd={4}>
              <PageHeader title="États financiers" subtitle="Sur la base des écritures comptables validées"
                icon={<NAVIGATION_ICONS.entries aria-hidden="true" size={18} />}
                action={hasReport && report && snapshot ? (
                  <Button label="Exporter en CSV" variant="secondary"
                    onClick={() => exportStatement(view, start, end, report, checks, snapshot.companyName,
                      previous, previous ? previousPeriod : undefined)} />
                ) : undefined} />
              <TabList value={view} onChange={() => {}} hasDivider size="lg" aria-label="États financiers">
                <Tab value="cpc" label="CPC" href={reportHref("cpc", start, end)} />
                <Tab value="bilan" label="Bilan" href={reportHref("bilan", start, end)} />
              </TabList>
              <form onSubmit={event => {
                event.preventDefault();
                if (from && until) router.push(reportHref(view, from, until));
              }}>
                <HStack gap={3} wrap="wrap" vAlign="end">
                  <DateInput label="Début de l’exercice" value={from} max={today as ISODate} onChange={setFrom} />
                  <DateInput label={view === "bilan" ? "Bilan au" : "Date de fin"} value={until} min={from} max={today as ISODate} onChange={setUntil} />
                  <Button type="submit" variant="primary" label="Afficher" isDisabled={!from || !until} />
                </HStack>
              </form>
            </VStack>

            {!validPeriod ? (
              <Banner status="error" title="Période invalide" description="Sélectionnez des dates dans un même exercice, jusqu’à aujourd’hui." />
            ) : !report ? (
              <Banner status="error" title="États financiers indisponibles" description="Impossible de lire la balance comptable. Réessayez dans quelques instants." />
            ) : (
              <VStack gap={6}>
                <Banner status={checks.length || report.closingEntries ? "warning" : "info"} title="Provisoire" collapsible={false}
                  description="Faites vérifier les soldes et les écritures de clôture avant tout usage fiscal.">
                  {checks.length > 0 && (
                    <VStack as="ul" gap={1}>
                      {checks.map(check => <li key={check}><Text size="sm">{check}</Text></li>)}
                    </VStack>
                  )}
                </Banner>
                {report.closingEntries ? (
                  <Banner status="warning" title="Écritures de clôture détectées"
                    description="Pour afficher les états, utilisez une balance avant virement du résultat. Les écritures validées restent consultables ci-dessous." />
                ) : !hasReport ? (
                  <Text role="status">Aucune écriture validée pour cette période.</Text>
                ) : (
                  <>
                    <Text size="sm" type="supporting">
                      Du {formatDate(start)} au {formatDate(end)}.
                      {previous && previousPeriod && ` Comparatif du ${formatDate(previousPeriod.start)} au ${formatDate(previousPeriod.end)}.`}
                    </Text>
                    {view === "cpc" ? (
                      <ReportTable title="Compte de produits et charges" rows={report.cpc} previous={previous?.cpc}
                        onAccountGroup={showAccountGroup} activeGroups={activeGroups} />
                    ) : (
                      <VStack gap={6} className="lg:grid lg:grid-cols-2 lg:items-start">
                        <ReportTable title="Actif" rows={report.actif} previous={previous?.actif}
                          onAccountGroup={showAccountGroup} activeGroups={activeGroups} />
                        <ReportTable title="Passif" rows={report.passif} previous={previous?.passif}
                          onAccountGroup={showAccountGroup} activeGroups={activeGroups} />
                      </VStack>
                    )}
                  </>
                )}
                {targetAccount && (
                  <VStack id="detail-compte" as="section" gap={3}>
                    <HStack gap={3} wrap="wrap" hAlign="between" vAlign="center">
                      <Heading level={4} accessibilityLevel={2}>Écritures du compte {targetAccount.code}</Heading>
                      <Button href={reportHref(view, start, end)} label="Fermer le détail" variant="secondary" size="sm" />
                    </HStack>
                    {entries.length > 0 ? (
                      <Text size="sm" type="supporting">Lignes {evidenceOffset + 1} à {evidenceOffset + entries.length} sur {targetAccount.lines}.</Text>
                    ) : <Text size="sm" type="supporting">Aucune écriture sur cette page.</Text>}
                    {entries.length > 0 && <Table density="compact" idKey="id" columns={evidenceColumns} data={entries} />}
                    <HStack gap={2} wrap="wrap">
                      {evidencePage > 1 && <Button label="Page précédente" variant="secondary" size="sm"
                        href={reportHref(view, start, end, targetAccount.code, evidencePage - 1)} />}
                      {evidenceOffset + entries.length < targetAccount.lines && <Button label="Page suivante" variant="secondary" size="sm"
                        href={reportHref(view, start, end, targetAccount.code, evidencePage + 1)} />}
                    </HStack>
                  </VStack>
                )}
                {report.accounts.length > 0 && (
                  <VStack as="section" id="balance-comptes" tabIndex={-1} gap={3}>
                    <HStack hAlign="between" gap={2} wrap="wrap" vAlign="center">
                      <Heading level={4} accessibilityLevel={2}>Balance des comptes</Heading>
                      {accountGroup && <Button label="Tous les comptes" variant="secondary" size="sm" onClick={() => setAccountGroup(null)} />}
                    </HStack>
                    {accountGroupLabel && <Text size="sm" weight="semibold">{accountGroupLabel}</Text>}
                    <Text size="sm" type="supporting">Sélectionnez un compte pour consulter ses écritures validées.</Text>
                    <Table density="compact" idKey="code" columns={accountColumns} data={shownAccounts} />
                  </VStack>
                )}
              </VStack>
            )}
          </VStack>
        </LayoutContent>
      } />
    </InternationalizationProvider>
  );
}
