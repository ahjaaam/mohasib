"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Grid } from "@astryxdesign/core/Grid";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { bankLogo } from "@/components/BankLogo";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { usePlanEntitlements } from "@/hooks/usePlanEntitlements";
import {
  BANK_REFERENCE_LIMIT_MESSAGE,
  exceedsBankReferenceLimit,
  MOROCCAN_BANKS,
} from "@/lib/bank-account-registration";
import type { BankAccount, BankMovementDay } from "@/lib/bank-account-workspace";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import { ROUTES } from "@/lib/routes";
import { WORKSPACE_LABELS } from "@/lib/workspace-labels";
import BankImportModal from "../transactions/BankImportModal";
import { formatBankBalance, formatBankDate } from "../transactions/BankAccountHeader";
import BankMovementChart from "./BankMovementChart";

const emptyForm = { name: "", bankName: "", accountReference: "", currency: "MAD" };
const bankOptions = MOROCCAN_BANKS.map(name => ({ value: name, label: name, icon: bankLogo(name) }));

export default function BankAccounts({ accounts, movements, ownerId, canWrite, loadFailed }: {
  accounts: BankAccount[];
  movements: Record<string, BankMovementDay[]> | null;
  ownerId: string;
  canWrite: boolean;
  loadFailed: boolean;
}) {
  const router = useRouter();
  const { features } = usePlanEntitlements();
  const allowImport = canWrite && features.bank_import;
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState("");
  const [importAccount, setImportAccount] = useState<BankAccount | null>(null);
  const [newAccount, setNewAccount] = useState<BankAccount | null>(null);

  const rows = newAccount && !accounts.some(account => account.accountKey === newAccount.accountKey)
    ? [...accounts, newAccount] : accounts;
  const referenceTooLong = exceedsBankReferenceLimit(form.accountReference);

  async function addAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !form.bankName || referenceTooLong) return;
    setError("");
    setSaving(true);
    try {
      const response = await fetch("/api/bank/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "Impossible d’ajouter le compte bancaire.");
        return;
      }
      setNewAccount(result);
      setAdding(false);
      router.refresh();
    } catch {
      setError("Impossible d’ajouter le compte bancaire. Réessayez.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <VStack gap={5}>
        <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
          <HStack gap={2} vAlign="center">
            <HStack className="page-title-icon" hAlign="center" vAlign="center">
              <Icon icon={NAVIGATION_ICONS.bankAccounts} size="md" aria-hidden="true" />
            </HStack>
            <VStack gap={0.5}>
              <Heading level={1} weight="medium" className="text-lg leading-none">
                {WORKSPACE_LABELS.BANK_ACCOUNTS}
              </Heading>
              <Text type="supporting">Suivez les soldes et les mouvements de vos comptes.</Text>
            </VStack>
          </HStack>
          {canWrite && <Button label="Ajouter un compte bancaire" variant="primary" size="sm"
            icon={<Icon icon={Plus} aria-hidden="true" />} onClick={() => {
              setForm(emptyForm);
              setError("");
              setAdding(true);
            }} />}
        </HStack>
        {loadFailed && <Text as="p" role="status" type="supporting">Certains comptes ou relevés sont indisponibles.</Text>}
        {rows.length ? (
          <Grid columns={{ minWidth: 300, max: 3 }} gap={4} align="stretch">
            {rows.map(account => (
              <Card key={account.accountKey} className="min-w-0">
                <VStack gap={4} height="100%" hAlign="stretch" vAlign="between">
                  <HStack gap={2} vAlign="center">
                    {bankLogo(account.bankName, 32)}
                    <VStack gap={1} className="min-w-0">
                      <Heading level={2} className="break-words text-base">{account.name}</Heading>
                      <Text type="supporting">{[account.bankName, account.currency].filter(Boolean).join(" · ")}</Text>
                    </VStack>
                  </HStack>
                  <VStack gap={1}>
                    <Text type="supporting">Solde du dernier relevé</Text>
                    <Text weight="semibold" hasTabularNumbers>
                      {account.closingBalance === null ? "—" : formatBankBalance(account.closingBalance, account.currency)}
                    </Text>
                    {account.closingDate && <Text type="supporting">{formatBankDate(account.closingDate)}</Text>}
                  </VStack>
                  <VStack gap={1}>
                    <Text weight="semibold" size="sm">Mouvements · 30 derniers jours</Text>
                    <BankMovementChart data={movements?.[account.accountKey]} currency={account.currency}
                      unavailable={movements === null} />
                  </VStack>
                  <HStack gap={2} wrap="wrap">
                    <Button as={Link} href={`${ROUTES.TRANSACTIONS}?account=${account.accountKey}`} size="sm" variant="secondary"
                      label="Voir les mouvements" aria-label={`Voir les mouvements de ${account.name}`} />
                    {allowImport && <Button label="Importer un relevé" size="sm" variant="secondary"
                      aria-label={`Importer un relevé pour ${account.name}`} onClick={() => setImportAccount(account)} />}
                  </HStack>
                </VStack>
              </Card>
            ))}
          </Grid>
        ) : (
          <VStack gap={1} paddingBlock={4}>
            <Heading level={2}>{loadFailed ? "Comptes bancaires indisponibles" : "Aucun compte bancaire"}</Heading>
            {canWrite && <Text type="supporting">Ajoutez un compte pour y associer vos relevés bancaires.</Text>}
          </VStack>
        )}
      </VStack>
      <WorkspaceFormDrawer title="Ajouter un compte bancaire" open={adding} saving={saving} onClose={() => setAdding(false)}>
        <form onSubmit={addAccount}>
          <VStack gap={4} padding={4}>
            <FormLayout>
              <TextInput label="Nom du compte" value={form.name} isRequired isDisabled={saving}
                onChange={name => setForm(previous => ({ ...previous, name }))} />
              <Selector label="Banque" value={form.bankName} options={bankOptions} placeholder="Sélectionnez une banque"
                isRequired isDisabled={saving}
                onChange={bankName => setForm(previous => ({ ...previous, bankName }))} />
              <TextInput label="Numéro de compte, RIB ou IBAN" value={form.accountReference} isRequired isDisabled={saving}
                description="23 chiffres maximum."
                status={referenceTooLong ? { type: "error", message: BANK_REFERENCE_LIMIT_MESSAGE } : undefined}
                statusVariant="detached"
                onChange={accountReference => setForm(previous => ({ ...previous, accountReference }))} />
              <TextInput label="Devise" value={form.currency} isRequired isDisabled={saving}
                description="Code à trois lettres, par exemple MAD ou EUR."
                onChange={currency => setForm(previous => ({ ...previous, currency }))} />
            </FormLayout>
            {error && <Text as="p" role="alert">{error}</Text>}
            <HStack gap={2} hAlign="end" wrap="wrap">
              <Button label="Annuler" variant="secondary" isDisabled={saving} onClick={() => setAdding(false)} />
              <Button label="Ajouter le compte" variant="primary" type="submit" isLoading={saving}
                isDisabled={!form.name.trim() || !form.bankName || !form.accountReference.trim() || referenceTooLong || !form.currency.trim()} />
            </HStack>
          </VStack>
        </form>
      </WorkspaceFormDrawer>
      {allowImport && importAccount && (
        <BankImportModal open userId={ownerId} accounts={rows} preferredAccount={importAccount}
          onClose={() => setImportAccount(null)} onImported={() => router.refresh()} />
      )}
    </>
  );
}
