"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, type TableColumn } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import { addForecastDays, buildCashForecast, type BankBalance, type ExpectedMovement } from "@/lib/cash-forecast";
import TreasuryEditor, { type TreasuryEdit } from "./TreasuryEditor";

const dateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "medium", timeZone: "UTC" });
const amountFormat = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatDay = (day: string) => dateFormat.format(new Date(day));

function formatMoney(cents: number, currency: string) {
  return `${amountFormat.format(cents / 100)} ${currency}`;
}

export default function TreasuryPlanning({ accounts, legacyAccounts, movements, today, canWrite }: {
  accounts: BankBalance[];
  legacyAccounts: BankBalance[];
  movements: ExpectedMovement[];
  today: string;
  canWrite: boolean;
}) {
  const [selection, setSelection] = useState("");
  const [horizon, setHorizon] = useState("30");
  const [edit, setEdit] = useState<TreasuryEdit | null>(null);
  const currencies = [...new Set(accounts.map(account => account.currency))].sort();
  const selectableAccounts = [...accounts, ...legacyAccounts];
  const selectedAccount = selectableAccounts.find(account => account.id === selection)
    ?? (accounts.length === 0 ? legacyAccounts[0] : undefined);
  const currency = selectedAccount?.currency ?? (currencies.includes(selection) ? selection
    : currencies.includes("MAD") ? "MAD" : currencies[0]);
  const selectedAccounts = selectedAccount ? [selectedAccount] : accounts.filter(account => account.currency === currency);
  const accountsById = new Map(selectedAccounts.map(account => [account.id, account]));
  const selectedMovements = movements.filter(movement => accountsById.has(movement.account_id));
  const overdue = selectedMovements.filter(movement => movement.expected_on < today).length;
  const end = addForecastDays(today, Number(horizon) - 1);
  const forecast = buildCashForecast(selectedAccounts, selectedMovements, today, end);
  const stale = selectedAccounts.some(account => account.balance_as_of && account.balance_as_of < today);
  const money = (cents: number | null) => cents === null ? "Indisponible" : formatMoney(cents, currency);
  const shortfall = forecast.rows.find(row => row.balance !== null && row.balance < 0);

  const movementColumns: TableColumn<ExpectedMovement>[] = [
    { key: "label", header: "Libellé" },
    { key: "account_id", header: "Compte", renderCell: row => accountsById.get(row.account_id)?.name },
    { key: "expected_on", header: "Date prévue", renderCell: row => (
      <VStack gap={0}>
        <Text>{formatDay(row.expected_on)}</Text>
        {row.expected_on < today && <Text type="supporting">À replanifier</Text>}
      </VStack>
    ) },
    { key: "amount", header: "Montant", align: "end", renderCell: row => (
      `${row.direction === "in" ? "+" : "−"}${formatMoney(Math.round(row.amount * 100), currency)}`
    ) },
  ];
  if (canWrite) {
    movementColumns.push({ key: "actions", header: "Actions", align: "end", renderCell: row => (
      <Button label={`Modifier ${row.label}`} variant="ghost" size="sm"
        onClick={() => setEdit({ id: row.id, item: row })} />
    ) });
  }

  return (
    <>
      <VStack as="section" aria-label="Prévision de trésorerie" gap={3}>
        {!currency ? (
          <Text>Importez un relevé avec son solde de clôture pour préparer votre prévision.</Text>
        ) : (
          <>
            <HStack vAlign="end" gap={3} wrap="wrap">
              <Selector label="Périmètre" value={selectedAccount?.id ?? currency} onChange={setSelection}
                options={[
                  ...(currencies.length ? [{ type: "section" as const, title: "Par devise", options: currencies.map(value => ({ value, label: `Comptes avec relevé (${value})` })) }] : []),
                  ...(accounts.length ? [{ type: "section" as const, title: "Par compte", options: accounts.map(account => ({
                    value: account.id, label: `${account.bank_name ? `${account.bank_name} · ` : ""}${account.name} (${account.currency})`,
                  })) }] : []),
                  ...(legacyAccounts.length ? [{ type: "section" as const, title: "Comptes saisis précédemment", options: legacyAccounts.map(account => ({
                    value: account.id, label: `${account.name} (${account.currency})`,
                  })) }] : []),
                ]} />
              <Selector label="Horizon" value={horizon} onChange={setHorizon}
                options={["30", "60", "90"].map(value => ({ value, label: `${value} jours` }))} />
            </HStack>
            <Text type="supporting">
              Le calcul part des derniers soldes renseignés et inclut les mouvements prévus du {formatDay(today)} au {formatDay(end)}.
              Retirez les mouvements déjà compris dans les soldes.
            </Text>
            {forecast.startingBalance === null ? (
              <Banner status="warning" title="Le solde de départ est indisponible pour cette sélection." />
            ) : stale && (
              <Banner status="warning" title="Certains soldes datent d’avant aujourd’hui."
                description="Importez un relevé plus récent pour mettre à jour les soldes." />
            )}
            <HStack aria-live="polite" gap={5} wrap="wrap">
              {[
                { label: "Solde de départ", amount: forecast.startingBalance },
                { label: "Encaissements prévus", amount: forecast.totalIncoming },
                { label: "Décaissements prévus", amount: forecast.totalOutgoing },
                { label: "Solde projeté", amount: forecast.endingBalance },
              ].map(metric => (
                <VStack key={metric.label} gap={0}>
                  <Text type="supporting">{metric.label}</Text>
                  <Text type="large" weight="semibold" hasTabularNumbers>{money(metric.amount)}</Text>
                </VStack>
              ))}
            </HStack>
            {shortfall && <Text weight="semibold">Solde négatif prévu le {formatDay(shortfall.day)}.</Text>}
            <Table data={forecast.rows} idKey="day" columns={[
              { key: "day", header: "Date", renderCell: row => formatDay(row.day) },
              { key: "incoming", header: "Entrées prévues", align: "end", renderCell: row => money(row.incoming) },
              { key: "outgoing", header: "Sorties prévues", align: "end", renderCell: row => money(row.outgoing) },
              { key: "balance", header: "Solde projeté", align: "end", renderCell: row => money(row.balance) },
            ]} />
            <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
              <Heading level={2}>Mouvements prévus</Heading>
              {canWrite && <Button label="Ajouter un mouvement" variant="primary"
                onClick={() => setEdit({ id: crypto.randomUUID(), accountId: selectedAccounts[0]?.id })} />}
            </HStack>
            {overdue > 0 && <Text type="supporting">Les mouvements dont la date est passée sont hors prévision. Modifiez leur date s’ils sont toujours attendus.</Text>}
            {selectedMovements.length ? <Table data={selectedMovements} columns={movementColumns} idKey="id" /> : (
              <Text>Aucun mouvement prévu pour cette sélection.</Text>
            )}
          </>
        )}
      </VStack>
      {edit && <TreasuryEditor edit={edit} accounts={selectableAccounts} today={today} onClose={() => setEdit(null)} />}
    </>
  );
}
