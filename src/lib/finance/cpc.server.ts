import "server-only";
import type { createClient } from "../supabase/server";
import { createCpcTotals, type CpcPeriod, type CpcReport } from "./cpc";

const batchSize = 500;

export async function loadCpcReports(
  supabase: Awaited<ReturnType<typeof createClient>>,
  companyId: string,
  periods: CpcPeriod[],
  goLiveDate: string | null,
): Promise<CpcReport[] | null> {
  if (!periods.length) return [];
  const totals = periods.map(period => ({ ...period, amounts: createCpcTotals() }));
  const from = periods.map(period => period.start).sort()[0];
  const until = periods.map(period => period.end).sort().at(-1)!;
  const start = goLiveDate && goLiveDate > from ? goLiveDate : from;
  if (start > until) return totals.map(period => period.amounts.report());
  let cursor: string | undefined;

  try {
    for (;;) {
      let query = supabase.from("ecritures_comptables")
        .select("id, date_ecriture, compte, compte_label, debit, credit")
        .eq("company_id", companyId)
        .is("dossier_id", null)
        .eq("is_validated", true)
        .or("compte.like.6*,compte.like.7*")
        .gte("date_ecriture", start)
        .lte("date_ecriture", until)
        .order("id")
        .limit(batchSize);
      if (cursor) query = query.gt("id", cursor);
      const { data, error } = await query;
      if (error) return null;

      for (const entry of data) {
        for (const period of totals) {
          if (entry.date_ecriture >= period.start && entry.date_ecriture <= period.end) period.amounts.add(entry);
        }
      }
      if (data.length < batchSize) break;
      cursor = data[data.length - 1].id;
    }

    return totals.map(period => period.amounts.report());
  } catch {
    return null;
  }
}
