import "server-only";
import { adminContext } from "./admin-data";
import type { AdminDateRange } from "./admin-date-range";
export type AdminReport = {
  accounts: number; new_accounts: number; activated_new_accounts: number; active_accounts: number; unattributed_events: number;
  free: number; trials: number; suspended: number; expiring: number; paid_contracts: number; mrr: number; confirmed_payments: number;
  open_demos: number; pending_signups: number; open_support: number; open_requests: number; usage: Record<string, number>; plans: Record<string, number>;
};
export async function getAdminReport(range: AdminDateRange): Promise<AdminReport | null> {
  const { admin } = await adminContext();
  const { data, error } = await admin.rpc("admin_product_report", { p_from: range.from, p_to: range.to });
  return error ? null : data as AdminReport;
}
