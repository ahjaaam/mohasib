import { requireTreasuryAccess } from "@/lib/treasury-access.server";
import { loadBankBalances, loadRecentBankMovements } from "../tresorerie/data.server";
import BankAccounts from "./BankAccounts";

export default async function BankAccountsPage() {
  const { db, supabase, companyId, ownerId, canWrite } = await requireTreasuryAccess();
  const [{ bankAccounts, loadFailed, schemaPending }, movements] = await Promise.all([
    loadBankBalances(db, companyId, ownerId, false, true),
    loadRecentBankMovements(supabase, ownerId),
  ]);

  return <BankAccounts accounts={bankAccounts} movements={movements} ownerId={ownerId} canWrite={canWrite}
    loadFailed={loadFailed || schemaPending} />;
}
