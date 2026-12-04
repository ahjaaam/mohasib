import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentCompanyId, getCurrentUserForDossier } from "@/lib/email-oauth";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (body.purpose !== undefined && body.purpose !== "send" && body.purpose !== "receive") return NextResponse.json({ error: "invalid_purpose" }, { status: 400 });
  const sending = body.purpose === "send";
  const dossierId = typeof body.dossierId === "string" ? body.dossierId : null;
  const admin = createAdminClient();

  if (dossierId) {
    const user = await getCurrentUserForDossier(dossierId);
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { error } = await admin.from("dossiers").update(sending ? {
      gmail_send_token_encrypted: null, gmail_send_email: null, gmail_send_connected_at: null,
    } : {
      gmail_token_encrypted: null,
      gmail_email: null,
      gmail_connected_at: null,
      gmail_last_sync: null,
    }).eq("id", dossierId);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  const { companyId } = await getCurrentCompanyId();
  if (!companyId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { error } = await admin.from("companies").update(sending ? {
    gmail_send_token_encrypted: null, gmail_send_email: null, gmail_send_connected_at: null,
  } : {
    gmail_token_encrypted: null,
    gmail_email: null,
    gmail_label_id: null,
    gmail_connected_at: null,
    gmail_last_sync: null,
  }).eq("id", companyId);

  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
