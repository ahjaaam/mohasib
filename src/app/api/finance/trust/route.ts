import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { loadFinanceTrustReport, readFinancePeriod } from "../../../../lib/finance/report.server";
import { FINANCE_METRICS, type FinanceMetric } from "../../../../lib/finance/report";

export async function GET(request: Request) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return Response.json({ error: "Connexion requise." }, { status: 401 });
  const input = new URL(request.url).searchParams;
  const ids = z.object({ company: z.uuid(), dossier: z.uuid().nullable() })
    .safeParse({ company: input.get("company"), dossier: input.get("dossier") });
  const period = readFinancePeriod(input.get("from") ?? undefined, input.get("until") ?? undefined);
  const metric = input.get("metric");
  if (!ids.success || !period || (metric && !Object.hasOwn(FINANCE_METRICS, metric))) {
    return Response.json({ error: "Entreprise, période ou indicateur invalide." }, { status: 400 });
  }
  try {
    const report = await loadFinanceTrustReport(db, ids.data.company, ids.data.dossier, period);
    if (!report) return Response.json({ error: "Contrôle introuvable." }, { status: 404 });
    if (metric) {
      const key = metric as FinanceMetric;
      return Response.json({ asOf: report.asOf, from: report.from, until: report.until,
        amountMad: report.totals[key], rowCount: report.traces[key].length, lines: report.traces[key] });
    }
    return Response.json(report);
  } catch {
    return Response.json({ error: "Impossible de produire un instantané complet." }, { status: 503 });
  }
}
