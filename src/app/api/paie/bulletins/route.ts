import { PDFDocument } from "pdf-lib";
import { getWorkspaceHrAccess } from "@/lib/workspace-hr.server";
import { PAYSLIP_MAX_BYTES } from "../../../../lib/payslip-register";
import { archivePayslip, payslipFailure as failure, payslipFilingFields } from "./archive";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return failure("Origine non autorisée.", 403);
  const access = await getWorkspaceHrAccess();
  if (!access?.writable) return failure("Vous ne pouvez pas déposer de bulletin.", 403);
  if (Number(request.headers.get("content-length")) > PAYSLIP_MAX_BYTES + 65536) return failure("Taille maximale du fichier : 4 Mo.", 413);
  const form = await request.formData().catch(() => null);
  if (!form) return failure("Fichier absent.", 400);
  const input = payslipFilingFields.safeParse({ employee: form.get("employee"), month: form.get("month"),
    previous: form.get("previous") || null, reason: form.get("reason") ?? "" });
  const file = form.get("file");
  if (!input.success || !(file instanceof File) || file.size === 0 || file.size > PAYSLIP_MAX_BYTES) {
    return failure("Sélectionnez un salarié, un mois et un PDF de 4 Mo maximum.", 400);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") return failure("Le fichier doit être un PDF.", 400);
  try {
    const pdf = await PDFDocument.load(bytes, { throwOnInvalidObject: true, updateMetadata: false });
    if (!pdf.getPageCount()) return failure("Le PDF est vide.", 400);
  } catch {
    return failure("Le PDF ne peut pas être lu. Choisissez un fichier lisible et sans mot de passe.", 400);
  }

  return archivePayslip(access, input.data, bytes);
}
