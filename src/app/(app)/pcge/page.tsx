import { redirect } from "next/navigation";
import { ROUTES } from "@/lib/routes";
import { getPcgeAccess } from "./access.server";
import { coreAccounts } from "./accounts";
import PcgeAccounts, { type AccountRow, type PcgePeriod } from "./PcgeAccounts";

type PcgeSnapshot = PcgePeriod & {
  accounts: Array<Omit<AccountRow, "label"> & { label: string | null }>;
};

export default async function PcgePage() {
  const access = await getPcgeAccess();
  if (!access) redirect(ROUTES.FACTURES);

  const { data, error } = await access.db.rpc("workspace_pcge_snapshot", { p_company: access.companyId });
  const snapshot = error ? null : data as PcgeSnapshot | null;
  const accounts = new Map<string, AccountRow>();

  for (const [code, label] of coreAccounts) {
    accounts.set(code, { code, label, debit: 0, credit: 0, balance: 0, custom: false });
  }
  for (const row of snapshot?.accounts ?? []) {
    accounts.set(row.code, {
      ...row,
      label: coreAccounts.get(row.code) ?? row.label ?? "Compte sans libellé",
    });
  }

  const rows = snapshot ? [...accounts.values()].sort((a, b) => a.code.localeCompare(b.code, "fr")) : null;
  const period = snapshot ? { yearStart: snapshot.yearStart, startDay: snapshot.startDay, today: snapshot.today } : null;
  return <PcgeAccounts accounts={rows} period={period} canAdd={access.canAdd} />;
}
