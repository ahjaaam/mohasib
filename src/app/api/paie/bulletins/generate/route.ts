import { z } from "zod";
import { getWorkspaceHrAccess, readEmployeeFile } from "@/lib/workspace-hr.server";
import { businessDate } from "../../../../../lib/finance/period";
import { renderWorkspacePayslip, WorkspacePayslipTextError, workspacePayslipAmountsSchema } from "../../../../../lib/pdf/workspacePayslip";
import { employeeName, hrMonth, isEmployed } from "../../../../../lib/workspace-hr";
import { archivePayslip, payslipFailure as failure, payslipFilingFields } from "../archive";

const generationFields = payslipFilingFields.extend({
  position: z.string().trim().min(1).max(120),
  amounts: workspacePayslipAmountsSchema,
});

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return failure("Origine non autorisée.", 403);
  const access = await getWorkspaceHrAccess();
  if (!access?.writable) return failure("Vous ne pouvez pas générer de bulletin.", 403);

  const body = await request.json().catch(() => null);
  const input = generationFields.safeParse(body);
  if (!input.success) {
    const fields = input.error.issues.map(issue => issue.path.at(-1));
    if (fields.includes("confirmedGrossCentimes")) return failure("Le salaire brut confirmé ne correspond pas aux éléments de rémunération.", 422);
    if (fields.includes("confirmedNetCentimes")) return failure("Le net à payer confirmé ne correspond pas au brut, aux avantages en nature et aux retenues.", 422);
    return failure("Vérifiez la catégorie professionnelle, la date et les éléments chiffrés du bulletin.", 400);
  }

  const { employee, month, previous, reason, position, amounts } = input.data;
  if (previous && !reason) return failure("Précisez le motif de la correction.", 400);
  const today = businessDate();
  const period = hrMonth(month, today);
  if (amounts.issuedOn < period.from || amounts.issuedOn > today) {
    return failure("La date de délivrance doit être comprise entre le début du mois de paie et aujourd’hui.", 422);
  }

  const [{ file, error }, company] = await Promise.all([
    readEmployeeFile(access, employee),
    access.db.from("companies").select("raison_sociale,address,city,postal_code,cnss")
      .eq("id", access.company).eq("user_id", access.actor).maybeSingle(),
  ]);
  if (error || company.error) return failure("Impossible de vérifier les informations du bulletin. Réessayez.", 503);
  if (!file) return failure("Salarié introuvable.", 404);
  if ((!previous && !isEmployed(file.employee, period.from, period.to)) || amounts.issuedOn < file.employee.hired_on) {
    return failure("Vérifiez la période d’emploi du salarié et la date de délivrance.", 422);
  }
  if (!file.cnssNumber?.trim()) return failure("Renseignez le numéro CNSS dans la fiche du salarié.", 422);

  const employer = company.data;
  if (!employer?.raison_sociale?.trim() || !employer.address?.trim() || !employer.cnss?.trim()) {
    return failure("Renseignez la raison sociale, l’adresse et le numéro d’affiliation CNSS dans les paramètres de l’entreprise.", 422);
  }
  const city = [employer.postal_code, employer.city].filter(Boolean).join(" ");

  let bytes: Uint8Array;
  try {
    bytes = await renderWorkspacePayslip({
      employer: { name: employer.raison_sociale, address: [employer.address, city].filter(Boolean).join(", "), cnss: employer.cnss },
      employee: { name: employeeName(file.employee), position, cnss: file.cnssNumber, hiredOn: file.employee.hired_on },
      month,
      amounts,
    });
  } catch (error) {
    if (error instanceof WorkspacePayslipTextError) return failure(error.message, 422);
    return failure("Impossible de générer le PDF du bulletin. Réessayez.", 503);
  }
  return archivePayslip(access, input.data, bytes);
}
