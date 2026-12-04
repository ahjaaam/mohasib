import { resolveAccountOwnerId } from "@/lib/account-owner";
import { authorizePermission } from "@/lib/api-permissions";
import { receivablesToday } from "@/lib/customer-receivables";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

async function getSource(params: Promise<{ id: string }>) {
  const { id } = await params;
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { response: Response.json({ error: "Connectez-vous." }, { status: 401 }) };

  const ownerId = await resolveAccountOwnerId(user.id);
  const { data: invoice, error } = await db.from("invoices")
    .select("id, dossier_id, status, invoice_type, client_id, currency, recurring_source_invoice_id, project_billing_project_id")
    .eq("id", id).eq("user_id", ownerId).maybeSingle();
  if (error || !invoice) return { response: Response.json({ error: "Facture introuvable." }, { status: 404 }) };

  const permission = await authorizePermission("invoice", "create", { dossierId: invoice.dossier_id });
  if (permission.response) return { response: permission.response };
  return { invoice, ownerId, db, admin: createAdminClient() };
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const source = await getSource(params);
  if (source.response) return source.response;
  const { data, error } = await source.admin.from("recurring_invoice_schedules")
    .select("billing_day, next_run_on, last_run_on, enabled").eq("source_invoice_id", source.invoice.id).maybeSingle();
  if (error) return Response.json({ error: "Planification indisponible." }, { status: 503 });
  return Response.json({ schedule: data }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Format de requête non pris en charge." }, { status: 415 });
  }
  const source = await getSource(params);
  if (source.response) return source.response;
  const { invoice, admin, db, ownerId } = source;
  const input = await request.json().catch(() => null);
  const schedules = admin.from("recurring_invoice_schedules");

  if (input?.enabled === false) {
    const { data, error } = await schedules.update({ enabled: false, updated_at: new Date().toISOString() })
      .eq("source_invoice_id", invoice.id).select("billing_day, next_run_on, last_run_on, enabled").maybeSingle();
    if (error) return Response.json({ error: "Impossible de mettre la planification en pause." }, { status: 503 });
    return Response.json({ schedule: data });
  }

  const day = input?.billingDay;
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return Response.json({ error: "Choisissez un jour du mois entre 1 et 31." }, { status: 422 });
  }
  if (invoice.project_billing_project_id) {
    return Response.json({ error: "Les factures établies à partir des postes d’un projet ne peuvent pas être récurrentes." }, { status: 422 });
  }

  if (invoice.invoice_type !== "facture" || invoice.currency !== "MAD" || !invoice.client_id || invoice.recurring_source_invoice_id
    || !["sent", "paid", "overdue", "partiellement_payee"].includes(invoice.status)) {
    return Response.json({ error: "Choisissez une facture émise en MAD qui n’a pas été générée par une récurrence." }, { status: 422 });
  }
  const clients = db.from("clients").select("id").eq("id", invoice.client_id).eq("user_id", ownerId);
  const customer = await (invoice.dossier_id
    ? clients.eq("dossier_id", invoice.dossier_id) : clients.is("dossier_id", null)).maybeSingle();
  if (customer.error || !customer.data) {
    return Response.json({ error: "Client introuvable dans cet espace." }, { status: 422 });
  }

  const { data, error } = await admin.rpc("set_recurring_invoice_schedule", {
    p_source: invoice.id,
    p_day: day,
    p_today: receivablesToday(),
  });
  if (error || !data) return Response.json({ error: "Impossible d’enregistrer la planification." }, { status: 503 });
  return Response.json({ schedule: data });
}
