import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { PAYSLIP_BUCKET, payslipStoragePath } from "../../../../lib/payslip-register";
import { ROUTES } from "../../../../lib/routes";
import { isHrMonth } from "../../../../lib/workspace-hr";
import type { getWorkspaceHrAccess } from "@/lib/workspace-hr.server";

export const payslipFilingFields = z.object({
  employee: z.uuid(),
  month: z.string().refine(isHrMonth),
  previous: z.uuid().nullable(),
  reason: z.string().trim().max(250),
});

const filingErrors: Record<string, string> = {
  payslip_version_conflict: "Une autre version a été archivée. Actualisez le registre avant de réessayer.",
  payslip_reason_required: "Précisez le motif de la correction.",
  hr_employee_outside_period: "Ce salarié ne fait pas partie du mois sélectionné.",
  hr_period_invalid: "Mois invalide.",
  hr_forbidden: "Vous ne pouvez pas déposer de bulletin.",
};

export function payslipFailure(error: string, status: number) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function archivePayslip(
  access: NonNullable<Awaited<ReturnType<typeof getWorkspaceHrAccess>>>,
  { employee, month, previous, reason }: z.infer<typeof payslipFilingFields>,
  bytes: Uint8Array,
) {
  if (previous && !reason) return payslipFailure(filingErrors.payslip_reason_required, 400);

  const id = randomUUID();
  const path = payslipStoragePath(access.company, id);
  const bucket = access.db.storage.from(PAYSLIP_BUCKET);
  const upload = await bucket.upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (upload.error) return payslipFailure("Impossible d’archiver le PDF.", 503);

  const { data: recorded, error } = await access.db.rpc("archive_workspace_payslip", {
    p_company: access.company, p_actor: access.actor, p_employee: employee, p_month: `${month}-01`,
    p_id: id, p_previous: previous, p_sha256: createHash("sha256").update(bytes).digest("hex"), p_reason: reason || null,
  });

  const rejected = error && Object.hasOwn(filingErrors, error.message);
  // Keep the staging file when the transaction outcome is unknown.
  if (rejected || (!error && typeof recorded === "string" && recorded !== id)) await bucket.remove([path]);
  if (error || typeof recorded !== "string") {
    return payslipFailure(rejected ? filingErrors[error.message] : "Impossible de confirmer l’archivage. Actualisez le registre avant de réessayer.", rejected ? 409 : 503);
  }

  revalidatePath(ROUTES.PAIE);
  return Response.json({ id: recorded }, { status: recorded === id ? 201 : 200, headers: { "Cache-Control": "private, no-store" } });
}
