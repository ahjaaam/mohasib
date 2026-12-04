import Link from "next/link";
import { Card } from "@astryxdesign/core/Card";
import { Grid } from "@astryxdesign/core/Grid";
import { Heading, Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { bankStatementKey, type BankStatement } from "@/lib/bank-account-workspace";
import { ROUTES } from "@/lib/routes";
import { allBankAccounts, formatBankBalance, formatBankDate, unassignedBankAccount } from "./BankAccountHeader";

export default function BankStatementHistory({ statements, selected, loading, loadFailed }: {
  statements: BankStatement[];
  selected: string;
  loading: boolean;
  loadFailed: boolean;
}) {
  const rows = statements.filter(row => selected === allBankAccounts
    || (selected === unassignedBankAccount ? !row.accountKey : row.accountKey === selected));
  return (
    <VStack as="section" aria-labelledby="bank-statement-history-title" gap={3}>
      <Heading level={2} id="bank-statement-history-title">Relevés bancaires</Heading>
      {rows.length ? (
        <Grid columns={{ minWidth: 300, max: 3 }} gap={4} align="stretch">
          {rows.map(statement => {
            const key = bankStatementKey(statement);
            const name = statement.bankName && statement.bankName !== statement.name
              ? `${statement.bankName} · ${statement.name}` : statement.name;
            return (
              <Link key={key} href={`${ROUTES.TRANSACTIONS}?${new URLSearchParams({ statement: key })}`} prefetch={false}
                className="block min-w-0 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">
                <Card height="100%" className="hover:bg-astryx-hover">
                  <VStack gap={3}>
                    <VStack gap={1}>
                      <Heading level={3} className="break-words text-base">{name}</Heading>
                      {statement.closingDate && <Text type="supporting">Clôturé le {formatBankDate(statement.closingDate)}</Text>}
                    </VStack>
                    <VStack gap={1}>
                      <Text type="supporting">Solde du relevé</Text>
                      <Text type="large" weight="semibold" hasTabularNumbers>
                        {statement.closingBalance == null ? "Non renseigné" : formatBankBalance(statement.closingBalance, statement.currency)}
                      </Text>
                    </VStack>
                    {statement.uploadedAt && <Text type="supporting">Importé le {formatBankDate(statement.uploadedAt)}</Text>}
                  </VStack>
                </Card>
              </Link>
            );
          })}
        </Grid>
      ) : (
        <Text as="p" type="supporting" role="status">
          {loading ? "Chargement des relevés…" : loadFailed ? "Historique des relevés indisponible." : "Aucun relevé enregistré pour cette sélection."}
        </Text>
      )}
    </VStack>
  );
}
