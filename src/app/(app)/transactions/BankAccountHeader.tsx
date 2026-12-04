"use client";

import type { ReactNode } from "react";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Selector } from "@astryxdesign/core/Selector";
import { Heading, Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { bankLogo } from "@/components/BankLogo";
import type { BankAccount, BankStatement } from "@/lib/bank-account-workspace";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";

export const allBankAccounts = "all";
export const unassignedBankAccount = "unassigned";

const dateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "medium", timeZone: "UTC" });

export function formatBankDate(date: string) {
  return dateFormat.format(new Date(date));
}

export function formatBankBalance(balance: number, currency: string) {
  return new Intl.NumberFormat("fr-MA", {
    style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(balance);
}

export default function BankAccountHeader({ accounts, selected, onSelect, loading, loadFailed, actions, statement, showBalance = true }: {
  accounts: BankAccount[];
  selected: string;
  onSelect: (key: string) => void;
  loading: boolean;
  loadFailed: boolean;
  actions: ReactNode;
  statement?: BankStatement;
  showBalance?: boolean;
}) {
  const account = statement ?? accounts.find(item => item.accountKey === selected);
  const options = [
    { value: allBankAccounts, label: "Tous les comptes" },
    ...accounts.map(item => {
      const rib = item.referenceSuffix && `RIB •••• ${item.referenceSuffix}`;
      return {
        value: item.accountKey,
        label: rib || item.name,
        icon: bankLogo(item.bankName),
        description: [rib && item.name !== `Compte •••• ${item.referenceSuffix}` && item.name, item.bankName, item.currency]
          .filter(Boolean).join(" · "),
      };
    }),
    { value: unassignedBankAccount, label: "Sans compte attribué" },
  ];
  return (
    <VStack as="header" gap={4} className="mb-5">
      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <HStack gap={2} vAlign="center" className="min-w-0 max-w-full">
          <HStack className="page-title-icon" hAlign="center" vAlign="center">
            <Icon icon={NAVIGATION_ICONS.transactions} size="md" />
          </HStack>
          <VStack gap={0.5} className="min-w-0">
            <HStack gap={2} vAlign="center">
              <Heading level={1} weight="medium" className="shrink-0 text-lg leading-none">Transactions</Heading>
              {statement ? <Text type="supporting" weight="semibold">{statement.name}</Text> : (
                <Selector label="Compte bancaire" isLabelHidden variant="ghost" size="sm" presentation="adaptive"
                  data-bank-account-picker=""
                  options={options} value={selected} onChange={onSelect} isLoading={loading}
                  startIcon={bankLogo(account?.bankName)}
                  renderValue={option => <Text type="supporting" weight="semibold" maxLines={1}>{option.label}</Text>}
                  searchPlaceholder="Rechercher un compte…" emptySearchText="Aucun compte trouvé"
                  hasSearch={accounts.length > 8} />
              )}
            </HStack>
            <Text as="p" type="supporting">Suivez vos mouvements et consultez vos relevés bancaires.</Text>
          </VStack>
        </HStack>
        {actions}
      </HStack>
      {showBalance && (
        <>
          <Divider />
          <VStack gap={1} aria-live="polite">
            <Text type="label" color="secondary">{statement ? "Solde du relevé" : "Solde du dernier relevé importé"}</Text>
            {account?.closingBalance != null ? (
              <Text type="display-2" hasTabularNumbers>{formatBankBalance(account.closingBalance, account.currency)}</Text>
            ) : (
              <Text type="supporting">
                {loading ? "Chargement du solde…" : loadFailed ? "Solde indisponible." :
                  account ? "Solde non renseigné sur le relevé." :
                  accounts.length && selected === allBankAccounts ? "Sélectionnez un compte pour afficher son solde." :
                  selected === unassignedBankAccount ? "Ces mouvements sont dépourvus de compte bancaire identifié." :
                  "Importez un relevé avec les informations de clôture pour afficher son solde."}
              </Text>
            )}
            {account?.closingDate && (statement || account.closingBalance != null) && (
              <Text type="supporting">Au {formatBankDate(account.closingDate)}</Text>
            )}
            {loadFailed && account?.closingBalance != null && <Text type="supporting">Certains relevés sont indisponibles.</Text>}
          </VStack>
        </>
      )}
    </VStack>
  );
}
