import { CalendarDays } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import PageHeader from "@/components/PageHeader";
import { formatDateInTimeZone } from "@/lib/dashboard-deadlines";
import { requireTreasuryAccess } from "@/lib/treasury-access.server";
import { loadExpectedMovements, loadTreasuryAccounts } from "../data.server";
import TreasuryPlanning from "../TreasuryPlanning";

export default async function CashForecastPage() {
  const { db, companyId, canWrite } = await requireTreasuryAccess();
  const today = formatDateInTimeZone(new Date(), "Africa/Casablanca");
  const [accounts, movements] = await Promise.all([
    loadTreasuryAccounts(db, companyId),
    loadExpectedMovements(db, companyId),
  ]);

  const schemaPending = accounts.kind === "schema-pending" || movements.kind === "schema-pending";
  const ready = accounts.kind === "ready" && movements.kind === "ready";
  const existingMovementAccounts = new Set(movements.kind === "ready" ? movements.rows.map(row => row.account_id) : []);

  return (
    <>
      <PageHeader title="Prévision de trésorerie" icon={<CalendarDays size={18} aria-hidden="true" />} />
      {ready ? (
        <TreasuryPlanning accounts={accounts.statementAccounts}
          legacyAccounts={accounts.legacyAccounts.filter(account => existingMovementAccounts.has(account.id))}
          movements={movements.rows} today={today} canWrite={canWrite} />
      ) : schemaPending ? (
        <Banner status="warning" title="La prévision sera disponible après la mise à jour de la base de données." />
      ) : (
        <Banner status="error" title="Impossible de charger la prévision de trésorerie." />
      )}
    </>
  );
}
