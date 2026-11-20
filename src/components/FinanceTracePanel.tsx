import Link from "next/link";
import { Heading, Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/Layout";
import { FINANCE_METRICS, type FinanceMetric } from "@/lib/finance/report";
import { addFinancialDays, FINANCE_TIME_ZONE } from "@/lib/finance/period";
import { ROUTES } from "@/lib/routes";
import type { loadFinanceTrustReport } from "@/lib/finance/report.server";
import { formatCentimes } from "@/lib/finance/money";

type Report = NonNullable<Awaited<ReturnType<typeof loadFinanceTrustReport>>>;

const sourceLabels = {
  invoice: "Facture ou avoir", purchase: "Achat", ledger: "Écriture", payment: "Règlement",
  movement: "Mouvement bancaire", statement: "Relevé", collection: "Crédit non affecté", refund: "Remboursement",
};
const financialDisplay = new Intl.DateTimeFormat("fr-MA", {
  timeZone: FINANCE_TIME_ZONE, dateStyle: "short", timeStyle: "short",
});

export default function FinanceTracePanel({ report, metrics, dossier }: {
  report: Report; metrics: FinanceMetric[]; dossier?: string;
}) {
  return (
    <VStack gap={2} className="rounded-lg border border-astryx-border p-4">
      <Heading level={2}>Contrôle des chiffres</Heading>
      <Text size="sm">Du {report.from} au {addFinancialDays(report.until, -1)} · arrêté au {financialDisplay.format(new Date(report.asOf))}</Text>
      <Text size="sm">{report.discrepancies.length} écart(s) entre pièces, mouvements et écritures. {report.excludedForeignInvoices} document(s) en devises exclu(s).</Text>
      {metrics.map(metric => (
        <details key={metric}>
          <summary className="cursor-pointer py-1 text-sm">
            {FINANCE_METRICS[metric]} · {metric === "cashBalance" && !report.cashAccountCount
              ? "Aucun relevé vérifié" : `${report.totals[metric]} MAD`} · {report.traces[metric].length} ligne(s)
          </summary>
          <ul className="max-h-72 overflow-y-auto px-4 text-sm">
            {report.traces[metric].map(line => (
              <li className="py-1" key={`${line.source}:${line.id}`}>
                {line.date} · {sourceLabels[line.source]} · {line.source === "invoice"
                  ? <Link className="underline" href={dossier ? `/comptable-pro/dossiers/${dossier}/factures/${line.id}` : `/factures/${line.id}`}>{line.id}</Link>
                  : line.source === "purchase"
                    ? <Link className="underline" href={`/api/receipts/${line.id}/content`}>{line.id}</Link>
                    : line.source === "ledger"
                      ? <Link className="underline" href={`${dossier ? `/comptable-pro/dossiers/${dossier}` : ""}${ROUTES.ECRITURES}?periode=${line.date.slice(0, 7)}&q=${line.id}`}>{line.id}</Link>
                      : line.id} · {formatCentimes(BigInt(line.cents))} MAD
                {!!line.evidenceIds?.length && <Text size="sm">Sources liées · {line.evidenceIds.join(", ")}</Text>}
              </li>
            ))}
          </ul>
        </details>
      ))}
      {!!report.discrepancies.length && <details>
        <summary className="cursor-pointer py-1 text-sm">Voir les écarts</summary>
        <ul className="max-h-72 overflow-y-auto px-4 text-sm">
          {report.discrepancies.map(item => (
            <li key={`${item.source}:${item.id}`}>
              {item.id} · attendu {item.expected} MAD · comptabilisé {item.recorded} MAD · écart {item.delta} MAD
              {!!item.lineIds.length && <Text size="sm">Écritures · {item.lineIds.join(", ")}</Text>}
            </li>
          ))}
        </ul>
      </details>}
    </VStack>
  );
}
