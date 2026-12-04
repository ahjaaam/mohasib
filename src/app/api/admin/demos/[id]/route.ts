import { NextResponse } from "next/server";
import { z } from "zod";
import { logAdminAudit, requireAdminApi } from "@/lib/admin-api";
const schema = z.object({ status: z.enum(["nouveau", "contacté", "finalisé", "cancelled"]), admin_notes: z.string().trim().max(5000), company_id: z.union([z.uuid(), z.literal("")]) });
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, admin, response } = await requireAdminApi(); if (response) return response;
  const { id } = await params;
  const body = schema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ message: "Demande invalide" }, { status: 400 });
  const { data: old, error: readError } = await admin!.from("demo_requests").select("*").eq("id", id).maybeSingle();
  if (readError) return NextResponse.json({ message: "Lecture impossible" }, { status: 500 });
  if (!old) return NextResponse.json({ message: "Demande introuvable" }, { status: 404 });
  const values = { ...body.data, company_id: body.data.company_id || null };
  const { error } = await admin!.from("demo_requests").update(values).eq("id", id);
  if (error) return NextResponse.json({ message: "Enregistrement impossible. Vérifiez le compte associé." }, { status: 400 });
  await logAdminAudit({ adminEmail: user!.email!, action: "DEMO_UPDATE", entityType: "demo_request", entityId: id, entityLabel: old.email, companyId: values.company_id, oldValues: { status: old.status, admin_notes: old.admin_notes, company_id: old.company_id }, newValues: values });
  return NextResponse.json({ ok: true });
}
