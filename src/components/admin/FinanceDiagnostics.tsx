import { VStack, HStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadFinanceTrustReport, readFinancePeriod } from "@/lib/finance/report.server";
import FinanceTracePanel from "@/components/FinanceTracePanel";

export type FinanceDiagnosticSearch = { finance_from?: string; finance_until?: string; finance_dossier?: string };

export default async function FinanceDiagnostics({ companyId, dossiers, search }: {
  companyId: string; dossiers: { id: string; raison_sociale: string }[]; search: FinanceDiagnosticSearch;
}) {
  const selected = search.finance_dossier || null;
  const scopeValid = !selected || dossiers.some(dossier => dossier.id === selected);
  const period = readFinancePeriod(search.finance_from, search.finance_until);
  const defaults = period ?? readFinancePeriod(undefined, undefined)!;
  const requested = search.finance_from !== undefined || search.finance_until !== undefined;
  let report: Awaited<ReturnType<typeof loadFinanceTrustReport>> = null;
  if (requested && period && scopeValid) {
    report = await loadFinanceTrustReport(createAdminClient(), companyId, selected, period).catch(() => null);
  }

  return (
    <section id="controle-montants" className="mb-5 scroll-mt-24 rounded-md border border-astryx-border bg-white p-4">
      <VStack gap={2}>
        <Heading level={2}>Contrôle des montants par période</Heading>
        <form action={`/admin/comptes/${companyId}#controle-montants`}>
          <HStack gap={2} wrap="wrap">
            <label>Du <input required type="date" name="finance_from" defaultValue={defaults.from} /></label>
            <label>Au (exclu) <input required type="date" name="finance_until" defaultValue={defaults.until} /></label>
            <label>Dossier <select name="finance_dossier" defaultValue={selected ?? ""}>
              <option value="">Entreprise</option>
              {dossiers.map(dossier => <option key={dossier.id} value={dossier.id}>{dossier.raison_sociale}</option>)}
            </select></label>
            <Button type="submit" variant="secondary" label="Contrôler la période" />
          </HStack>
        </form>
        {requested && !report && <Text role="status">Contrôle indisponible. Vérifiez le dossier, les dates et que la période ne dépasse pas un an.</Text>}
        {report && <FinanceTracePanel report={report} dossier={selected ?? undefined} metrics={[
          "billedHt","ledgerRevenue","receivables","payables","collectedVat","deductibleVat","cashIn","cashOut","cashBalance",
        ]} />}
      </VStack>
    </section>
  );
}
