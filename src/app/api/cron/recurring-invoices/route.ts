import { timingSafeEqual } from "node:crypto";
import { receivablesToday } from "@/lib/customer-receivables";
import { getInvoiceNumberPrefix, getNextInvoiceDocumentNumber } from "@/lib/document-numbers";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const expected = Buffer.from(`Bearer ${secret ?? ""}`);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  if (!secret || expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const admin = createAdminClient();
  const today = receivablesToday();
  const { data: due, error } = await admin.from("recurring_invoice_schedules")
    .select("source_invoice_id, next_run_on, updated_at, invoices!inner(user_id, dossier_id)")
    .eq("enabled", true).lte("next_run_on", today).order("updated_at").order("source_invoice_id").limit(30);
  if (error) return new Response("Recurring invoice schedules unavailable", { status: 503 });

  let created = 0;
  let failed = 0;
  const deadline = Date.now() + 40_000;
  for (const schedule of due) {
    if (Date.now() > deadline) break;
    try {
      const invoice = schedule.invoices as unknown as { user_id: string; dossier_id: string | null };
      const scope = { userId: invoice.user_id, dossierId: invoice.dossier_id };
      const prefix = await getInvoiceNumberPrefix(admin, scope);
      const number = await getNextInvoiceDocumentNumber(admin, { ...scope, prefix, year: Number(today.slice(0, 4)) });
      const result = await admin.rpc("create_recurring_invoice_draft", {
        p_source: schedule.source_invoice_id,
        p_run_on: schedule.next_run_on,
        p_today: today,
        p_number: number,
      });
      if (result.error) throw result.error;
      if (result.data) created++;
    } catch (error) {
      failed++;
      console.error("[recurring-invoices]", schedule.source_invoice_id, error);
      await admin.from("recurring_invoice_schedules").update({ updated_at: new Date().toISOString() })
        .eq("source_invoice_id", schedule.source_invoice_id).eq("updated_at", schedule.updated_at);
    }
  }
  return Response.json({ created, failed });
}
