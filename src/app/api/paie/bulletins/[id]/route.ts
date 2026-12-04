import { createHash } from "node:crypto";
import { z } from "zod";
import { getWorkspaceHrAccess } from "@/lib/workspace-hr.server";
import { PAYSLIP_BUCKET, payslipStoragePath } from "../../../../../lib/payslip-register";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await getWorkspaceHrAccess();
  if (!access) return new Response("Accès refusé.", { status: 403, headers: noStore });
  const parsed = z.uuid().safeParse((await params).id);
  if (!parsed.success) return new Response("Bulletin introuvable.", { status: 404, headers: noStore });

  const { data, error } = await access.db.rpc("read_workspace_payslip_file", {
    p_company: access.company, p_actor: access.actor, p_id: parsed.data,
  });
  if (error) return new Response("Lecture du bulletin impossible.", { status: 503, headers: noStore });
  if (!data) return new Response("Bulletin introuvable.", { status: 404, headers: noStore });
  const slip = data as { sha256: string; month: string; version: number };
  const download = await access.db.storage.from(PAYSLIP_BUCKET).download(payslipStoragePath(access.company, parsed.data));
  if (download.error || !download.data) return new Response("Fichier indisponible.", { status: 502, headers: noStore });
  const bytes = await download.data.arrayBuffer();
  if (createHash("sha256").update(new Uint8Array(bytes)).digest("hex") !== slip.sha256) {
    return new Response("L’intégrité du bulletin ne peut pas être confirmée.", { status: 502, headers: noStore });
  }
  return new Response(bytes, {
    headers: {
      ...noStore, "Content-Type": "application/pdf", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `attachment; filename="bulletin-${slip.month.slice(0, 7)}-v${slip.version}.pdf"`,
    },
  });
}
