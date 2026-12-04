import { Landmark } from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { formatDateInTimeZone } from "@/lib/dashboard-deadlines";
import { can } from "@/lib/rbac";
import { requireTreasuryAccess } from "@/lib/treasury-access.server";
import BankBalances from "./BankBalances";
import { loadBankBalances } from "./data.server";
import TransactionsLink from "./TransactionsLink";

export default async function BankBalancesPage() {
  const { db, companyId, ownerId, userId, canWrite } = await requireTreasuryAccess();
  const canRecover = canWrite && await can({ companyId, userId, scope: "business" }, "document", "read");
  const balances = await loadBankBalances(db, companyId, ownerId, canRecover);
  const today = formatDateInTimeZone(new Date(), "Africa/Casablanca");

  return (
    <>
      <PageHeader title="Soldes bancaires" icon={<Landmark size={18} aria-hidden="true" />} action={<TransactionsLink />} />
      <BankBalances {...balances} today={today} />
    </>
  );
}
