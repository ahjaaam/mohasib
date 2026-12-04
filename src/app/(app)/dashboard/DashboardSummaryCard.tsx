import { Divider } from "@astryxdesign/core/Divider";
import { Text } from "@astryxdesign/core/Text";
import type { findUpcomingPaymentGap } from "@/lib/dashboard-summary-insights";
import { ROUTES } from "@/lib/routes";
import DashboardCard from "./DashboardCard";
import DashboardSummaryIcon from "./DashboardSummaryIcon";
import DashboardSummaryLink from "./DashboardSummaryLink";
import { overviewCards } from "./overview-preferences";

export type SummaryInvoiceAmounts = { currency: string; cents: number; count: number }[];

const amountFormat = new Intl.NumberFormat("fr-MA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const listFormat = new Intl.ListFormat("fr-MA");
const dueDateFormat = new Intl.DateTimeFormat("fr-MA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const paragraphSize = "[--text-body-size:theme(fontSize.dashboard-summary)]";

function formatAmount(amount: number, currency = "MAD") {
  return `${amountFormat.format(amount)} ${currency}`;
}

function formatBalances(amounts: SummaryInvoiceAmounts) {
  return listFormat.format(amounts.filter(group => group.count > 0)
    .map(({ cents, currency }) => formatAmount(cents / 100, currency)));
}

type UpcomingGap = ReturnType<typeof findUpcomingPaymentGap>;

function describeOutlook(customers: SummaryInvoiceAmounts | null, suppliers: SummaryInvoiceAmounts | null, gap: UpcomingGap) {
  const incoming = customers && formatBalances(customers);
  const outgoing = suppliers && formatBalances(suppliers);
  if (customers === null && suppliers === null) return "Les échéances clients et fournisseurs sont indisponibles.";
  if (customers !== null && suppliers !== null && !incoming && !outgoing) {
    return "Aucune facture ouverte n’arrive à échéance dans les 7 prochains jours.";
  }

  const due = [
    incoming ? `${incoming} à encaisser auprès des clients` : null,
    outgoing ? `${outgoing} à régler aux fournisseurs` : null,
  ].filter((value): value is string => value !== null);
  const context = due.length ? `Prévoyez ${listFormat.format(due)} dans les 7 prochains jours.`
    : `Aucune échéance ${customers === null ? "fournisseur" : "client"} dans les 7 prochains jours.`;

  if (customers === null || suppliers === null) {
    return `${context} Les échéances ${customers === null ? "clients" : "fournisseurs"} sont indisponibles.`;
  }
  if (gap) {
    const paymentDate = dueDateFormat.format(new Date(gap.paymentDate));
    const receiptDate = dueDateFormat.format(new Date(gap.receiptDate));
    return `${context} Vérifiez que le solde couvre ${formatAmount(gap.cents / 100, gap.currency)} le ${paymentDate}, avant les encaissements attendus le ${receiptDate}.`;
  }
  const incomingByCurrency = new Map(customers.map(({ currency, cents }) => [currency, cents]));
  const gaps = suppliers.map(({ currency, cents }) => ({ currency, cents: cents - (incomingByCurrency.get(currency) ?? 0) }))
    .filter(({ cents }) => cents > 0);
  if (!gaps.length) return context;
  if (!incoming) return `${context} Vérifiez le solde bancaire avant de programmer les paiements.`;

  const amountToCover = listFormat.format(gaps.map(({ cents, currency }) => formatAmount(cents / 100, currency)));
  return `${context} Même si les clients règlent à temps, prévoyez ${amountToCover} à couvrir sur le solde bancaire.`;
}

export default function DashboardSummaryCard({
  overdueCustomers, overdueSuppliers, bankReviews,
  upcomingCustomers, upcomingSuppliers, upcomingGap, pendingPurchases, hasCustomerWarnings,
}: {
  overdueCustomers: SummaryInvoiceAmounts | null;
  overdueSuppliers: SummaryInvoiceAmounts | null;
  bankReviews: number | null;
  upcomingCustomers: SummaryInvoiceAmounts | null;
  upcomingSuppliers: SummaryInvoiceAmounts | null;
  upcomingGap: UpcomingGap;
  pendingPurchases: SummaryInvoiceAmounts;
  hasCustomerWarnings: boolean;
}) {
  const lateCustomers = overdueCustomers && formatBalances(overdueCustomers);
  const lateSuppliers = overdueSuppliers && formatBalances(overdueSuppliers);
  const pendingCount = pendingPurchases.reduce((sum, group) => sum + group.count, 0);
  const pendingAmount = formatBalances(pendingPurchases.filter(group => group.cents > 0));
  const purchaseNotice = pendingCount > 0 ? (
    <>{pendingCount === 1 ? "Une facture fournisseur reste à valider" : `${pendingCount} factures fournisseurs restent à valider`}{pendingAmount && ` (${pendingAmount} de montants renseignés)`}. <DashboardSummaryLink
      href={`${ROUTES.INBOX}?view=pending`} label="Vérifiez les factures dans Achats" />.</>
  ) : null;

  const bankNotice = bankReviews ? (
    <>{bankReviews === 1 ? "Un mouvement bancaire reste à vérifier" : `${bankReviews} mouvements bancaires restent à vérifier`}. <DashboardSummaryLink
      href={`${ROUTES.TRANSACTIONS}?view=reconciliation`} label="Ouvrez le rapprochement" />.</>
  ) : null;
  const customerNotice = hasCustomerWarnings ? (
    <>Des règlements ou avoirs clients nécessitent une vérification. <DashboardSummaryLink
      href={ROUTES.RECOUVREMENT} label="Vérifiez les soldes dans le recouvrement" />.</>
  ) : null;

  return (
    <DashboardCard title={overviewCards.summary} titleIcon={<DashboardSummaryIcon />}>
      <Text as="p" type="body" color="secondary" className={paragraphSize}>
        <strong>À prioriser.</strong>{" "}
        {lateCustomers && <>Il reste {lateCustomers} à encaisser sur des factures en retard. <DashboardSummaryLink
          href={`${ROUTES.RECOUVREMENT}?echeance=retard`} label="Relancez ces clients" />. </>}
        {lateSuppliers && <>Il reste {lateSuppliers} à régler sur des factures échues. <DashboardSummaryLink
          href={`${ROUTES.A_PAYER}?echeance=retard`} label="Vérifiez les règlements à programmer" />.</>}
        {!lateCustomers && !lateSuppliers && "Aucune facture en retard détectée parmi les données disponibles."}
      </Text>
      {(purchaseNotice || bankNotice || customerNotice) && <>
        <Divider />
        <Text as="p" type="body" color="secondary" className={paragraphSize}>
          <strong>À vérifier.</strong> {purchaseNotice} {bankNotice} {customerNotice}
        </Text>
      </>}
      <Divider />
      <Text as="p" type="body" color="secondary" className={paragraphSize}><strong>Échéances à venir.</strong> {describeOutlook(upcomingCustomers, upcomingSuppliers, upcomingGap)}</Text>
    </DashboardCard>
  );
}
