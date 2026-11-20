import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return Response.json({ error: "Connexion requise." }, { status: 401 });
  const requestBody = z.object({ periodId: z.uuid(), reason: z.string().trim().min(1).max(500) });
  const parsed = requestBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Le motif et la période sont obligatoires." }, { status: 400 });
  const { error } = await db.rpc("reopen_accounting_period", {
    p_period: parsed.data.periodId, p_reason: parsed.data.reason,
  });
  if (error?.message === "period_reopen_forbidden") {
    return Response.json({ error: "Accès insuffisant." }, { status: 403 });
  }
  if (error) return Response.json({ error: "La période ne peut pas être rouverte." }, { status: 409 });
  return new Response(null, { status: 204 });
}
