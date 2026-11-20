import { calculateFinanceReport, type FinanceEvidence } from "./report";
import { addFinancialDays, businessDate, isFinancialDate } from "./period";

type Period = { from: string; until: string };

export function readFinancePeriod(from: unknown, until: unknown): Period | null {
  const today = businessDate();
  if (from === undefined && until === undefined) return { from: today.slice(0, 7) + "-01", until: addFinancialDays(today, 1) };
  if (!isFinancialDate(from) || !isFinancialDate(until) || from >= until
    || Date.parse(until) - Date.parse(from) > 366 * 86_400_000) return null;
  return { from, until };
}

type FinanceDb = { rpc(name: string, params: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };

export async function loadFinanceTrustReport(db: FinanceDb, company: string, dossier: string | null, period: Period) {
  const { data, error } = await db.rpc("finance_trust_evidence", {
    p_company: company, p_dossier: dossier, p_from: period.from, p_until: period.until,
  });
  if (error) throw new Error("La source de contrôle des montants est indisponible.");
  if (!data) return null;
  if (typeof data === "object" && "error" in data) {
    throw new Error("Trop de lignes pour établir un instantané complet.");
  }
  return calculateFinanceReport(data as FinanceEvidence);
}
