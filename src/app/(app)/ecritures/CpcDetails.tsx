import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Table, proportional } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import PageHeader from "@/components/PageHeader";
import { compteLabel } from "@/lib/cgnc-accounts";
import { formatCpcPeriod, type CpcPeriod, type CpcReport } from "@/lib/finance/cpc";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import { ROUTES } from "@/lib/routes";
import { formatCurrency } from "@/lib/utils";

export default function CpcDetails({ period, report }: { period: CpcPeriod | null; report: CpcReport | null }) {
  return (
    <VStack as="section" gap={4} aria-label="Détail du CPC">
      <PageHeader
        title="Compte de produits et charges (CPC)"
        subtitle={period ? formatCpcPeriod(period) : undefined}
        icon={<NAVIGATION_ICONS.entries size={18} aria-hidden="true" />}
        action={<Button href={ROUTES.DASHBOARD} label="Retour à l’aperçu" variant="secondary" size="sm" />}
      />
      {!period ? (
        <Text role="status">La période du CPC est invalide.</Text>
      ) : !report ? (
        <Text role="status">Le détail du CPC est indisponible.</Text>
      ) : !report.accounts.length ? (
        <Text type="supporting">Aucune écriture de produits ou de charges sur cette période.</Text>
      ) : (
        <>
          <HStack hAlign="between" gap={3} wrap="wrap">
            <Heading level={4} accessibilityLevel={2}>Résultat net</Heading>
            <Text weight="semibold" hasTabularNumbers>{formatCurrency(report.net)}</Text>
          </HStack>
          {([
            { key: "products", title: "Produits" },
            { key: "charges", title: "Charges" },
          ] as const).map(({ key, title }) => {
            const accounts = report.accounts.filter(account => account.kind === key);
            return (
              <VStack key={key} as="section" aria-label={title} gap={3}>
                <HStack hAlign="between" gap={3} wrap="wrap">
                  <Heading level={5} accessibilityLevel={2}>{title}</Heading>
                  <Text weight="semibold" hasTabularNumbers>{formatCurrency(report[key])}</Text>
                </HStack>
                {accounts.length > 0 && (
                  <VStack className="[--container-padding-block-start:var(--spacing-0)] [--container-padding-block-end:var(--spacing-0)]">
                    <Table
                      data={accounts.map(({ code, label, amount }) => {
                        const accountLabel = label || compteLabel(code);
                        return {
                          code,
                          account: accountLabel === code ? "Compte sans libellé" : accountLabel,
                          amount: formatCurrency(amount),
                        };
                      })}
                      columns={[
                        { key: "code", header: "Code" },
                        { key: "account", header: "Compte", width: proportional(3, { minWidth: 96 }) },
                        { key: "amount", header: "Montant net", align: "end", width: proportional(1, { minWidth: 108 }) },
                      ]}
                      density="compact"
                      idKey="code"
                    />
                  </VStack>
                )}
              </VStack>
            );
          })}
        </>
      )}
    </VStack>
  );
}
