"use client";

import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { VStack } from "@astryxdesign/core/Layout";
import { Table, type TableColumn } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import type { StatementBalance } from "./data.server";
import StatementBalanceEditor, { type RecoverableStatement } from "./StatementBalanceEditor";

const date = new Intl.DateTimeFormat("fr-MA", { dateStyle: "medium", timeZone: "UTC" });
const columns: TableColumn<StatementBalance>[] = [
  { key: "name", header: "Compte", renderCell: row => (
    <VStack gap={0}>
      <Text weight="semibold">{row.name}</Text>
      {row.bank_name && <Text type="supporting">{row.bank_name}</Text>}
    </VStack>
  ) },
  { key: "current_balance", header: "Solde de clôture", align: "end", renderCell: row =>
    row.current_balance === null ? "À confirmer"
      : new Intl.NumberFormat("fr-MA", { style: "currency", currency: row.currency }).format(row.current_balance) },
  { key: "balance_as_of", header: "Date du relevé", renderCell: row =>
    row.balance_as_of ? date.format(new Date(row.balance_as_of)) : "—" },
];

export default function BankBalances({ balances, recoverable, schemaPending, loadFailed, today }: {
  balances: StatementBalance[];
  recoverable: RecoverableStatement[];
  schemaPending: boolean;
  loadFailed: boolean;
  today: string;
}) {
  const [selected, setSelected] = useState<RecoverableStatement | null>(null);
  return (
    <VStack as="section" aria-label="Soldes bancaires" gap={3}>
      {schemaPending && <Banner status="warning" title="Les soldes des nouveaux relevés seront disponibles après la mise à jour de la base de données." />}
      {loadFailed && <Banner status="error" title="Impossible de charger tous les soldes bancaires." />}
      {balances.length > 0 && <Table data={balances} columns={columns} idKey="id" />}
      {recoverable.length > 0 && (
        <VStack as="section" aria-label="Relevés déjà importés" gap={2}>
          <Heading level={2}>Relevés déjà importés</Heading>
          <Table data={recoverable} idKey="id" columns={[
            { key: "fileName", header: "Relevé", renderCell: row => row.fileName ?? "Relevé bancaire" },
            { key: "uploadedAt", header: "Importé le", renderCell: row => date.format(new Date(row.uploadedAt)) },
            { key: "actions", header: "Solde de clôture", align: "end", renderCell: row => (
              <Button label={row.detailsSaved ? "Enregistrer le solde" : "Récupérer le solde"} size="sm" variant="ghost"
                onClick={() => setSelected(row)} />
            ) },
          ]} />
        </VStack>
      )}
      {!schemaPending && !loadFailed && balances.length === 0 && recoverable.length === 0 && (
        <Text>Aucun solde de clôture disponible.</Text>
      )}
      {selected && <StatementBalanceEditor statement={selected} today={today} onClose={() => setSelected(null)} />}
    </VStack>
  );
}
