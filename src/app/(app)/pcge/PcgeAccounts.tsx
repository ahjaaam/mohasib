"use client";

import { useState, type FormEvent } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack, Layout, LayoutContent, LayoutHeader, VStack } from "@astryxdesign/core/Layout";
import { Icon } from "@astryxdesign/core/Icon";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import french from "@astryxdesign/core/locales/fr-FR.generated.js";
import { Section } from "@astryxdesign/core/Section";
import { Table, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Plus, Search } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import { FINANCE_TIME_ZONE } from "@/lib/finance/period";
import { formatCurrency } from "@/lib/utils";
import { addPcgeAccount } from "./actions";

export type AccountRow = {
  code: string;
  label: string;
  debit: number;
  credit: number;
  balance: number;
  custom: boolean;
};

export type PcgePeriod = { yearStart: string; startDay: string; today: string };

const columns: TableColumn<AccountRow>[] = [
  { key: "code", header: "N° de compte" },
  { key: "label", header: "Libellé", width: proportional(3), renderCell: row => (
    <VStack gap={0.5}>
      <Text size="sm">{row.label}</Text>
      {row.custom && <Text size="sm" type="supporting">Compte personnalisé</Text>}
    </VStack>
  ) },
  { key: "debit", header: "Débit", align: "end", width: proportional(1), renderCell: row => formatCurrency(row.debit) },
  { key: "credit", header: "Crédit", align: "end", width: proportional(1), renderCell: row => formatCurrency(row.credit) },
  { key: "balance", header: "Solde net", align: "end", width: proportional(1), renderCell: row => (
    <Text size="sm" weight="semibold">{formatCurrency(row.balance)}</Text>
  ) },
];

const dateFormat = new Intl.DateTimeFormat("fr-MA", { dateStyle: "medium", timeZone: FINANCE_TIME_ZONE });

function formatDate(day: string) {
  return dateFormat.format(new Date(`${day}T00:00:00Z`));
}

function normalize(value: string) {
  return value.trim().toLocaleLowerCase("fr-MA").normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

function AccountDrawer({ onClose, onAdded }: { onClose: () => void; onAdded: (code: string) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      const result = await addPcgeAccount(form);
      if (result.code) onAdded(result.code);
      else setError(result.error);
    } catch {
      setError("Impossible d’ajouter le compte. Réessayez.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <WorkspaceFormDrawer open saving={saving} onClose={onClose} title="Nouveau compte comptable">
      <form onSubmit={submit}>
        <VStack gap={4}>
          {error && <Banner status="error" role="alert" title={error} />}
          <TextInput label="Numéro de compte" htmlName="code" inputMode="numeric"
            description="De 4 à 20 chiffres." value={code} onChange={setCode} isRequired isDisabled={saving} />
          <TextInput label="Libellé du compte" htmlName="label" value={label} onChange={setLabel} isRequired isDisabled={saving} />
          <HStack gap={2} hAlign="end" wrap="wrap">
            <Button label="Annuler" variant="secondary" onClick={onClose} isDisabled={saving} />
            <Button label="Ajouter le compte" variant="primary" type="submit" isLoading={saving} />
          </HStack>
        </VStack>
      </form>
    </WorkspaceFormDrawer>
  );
}

export default function PcgeAccounts({ accounts, period, canAdd }: {
  accounts: AccountRow[] | null;
  period: PcgePeriod | null;
  canAdd: boolean;
}) {
  const [query, setQuery] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [added, setAdded] = useState("");
  const term = normalize(query);
  const visible = accounts?.filter(row => row.code.includes(term) || normalize(row.label).includes(term));

  function onAdded(code: string) {
    setDrawerOpen(false);
    setQuery("");
    setAdded(code);
  }

  return (
    <InternationalizationProvider locale="fr-MA" messages={{ fr: french }}>
      <Layout padding={0}
        header={
          <LayoutHeader label="Plan comptable général des entreprises">
            <VStack paddingBlockEnd={4} gap={0}>
              <PageHeader title="PCGE" subtitle="Plan comptable général des entreprises"
                icon={<NAVIGATION_ICONS.entries size={18} aria-hidden="true" />}
                action={canAdd && accounts ? (
                  <Button label="Ajouter un compte" icon={<Icon icon={Plus} />}
                    variant="primary" onClick={() => setDrawerOpen(true)} />
                ) : undefined}
              />
              {period && (
                <VStack gap={3}>
                  <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                    <VStack className="w-full sm:w-64">
                      <TextInput label="Rechercher un compte" isLabelHidden type="search" startIcon={Search}
                        placeholder="N° de compte ou libellé" value={query} onChange={setQuery} hasClear />
                    </VStack>
                    <Text size="sm" type="supporting" role="status">
                      {visible?.length ?? 0} {visible?.length === 1 ? "compte" : "comptes"}
                    </Text>
                  </HStack>
                  <VStack gap={1}>
                    <Text weight="semibold">Cumul depuis le début de l’année</Text>
                    <Text size="sm" type="supporting">
                      Du {formatDate(period.yearStart)} au {formatDate(period.today)} · Écritures validées · Solde net = débit − crédit
                    </Text>
                    {period.startDay > period.yearStart && (
                      <Text size="sm" type="supporting">Début du suivi comptable le {formatDate(period.startDay)}.</Text>
                    )}
                  </VStack>
                </VStack>
              )}
            </VStack>
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={0} isScrollable={false} label="Comptes comptables">
            <VStack gap={3}>
              {added && <Banner status="success" role="status" title={`Compte ${added} ajouté.`}
                isDismissable dismissLabel="Fermer la confirmation" onDismiss={() => setAdded("")} />}
              {!visible ? <Banner status="error" title="Le plan comptable est temporairement indisponible." /> : visible.length > 0 ? (
                <>
                  <Text size="sm" type="supporting" className="sm:hidden">
                    Faites défiler le tableau vers la droite pour voir les montants.
                  </Text>
                  <Section padding={0} className="min-w-0 overflow-hidden rounded-lg border border-astryx-border">
                    <Table aria-label="Comptes et cumuls depuis le début de l’année" data={visible} columns={columns}
                      idKey="code" density="compact" textOverflow="wrap" />
                  </Section>
                </>
              ) : (
                <EmptyState title="Aucun compte trouvé"
                  actions={<Button label="Effacer la recherche" variant="secondary" onClick={() => setQuery("")} />} />
              )}
            </VStack>
          </LayoutContent>
        }
      />
      {drawerOpen && <AccountDrawer onClose={() => setDrawerOpen(false)} onAdded={onAdded} />}
    </InternationalizationProvider>
  );
}
