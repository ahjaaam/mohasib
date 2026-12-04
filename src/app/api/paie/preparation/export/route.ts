import { absenceKinds, isEmployed, isHrMonth, hrMonth, payrollPreparationBase } from "../../../../../lib/workspace-hr";
import { csvFile } from "../../../../../lib/chat-business";
import { payrollPreparationIssues } from "../../../../../lib/payslip-register";
import { businessDate } from "../../../../../lib/finance/period";
import { payrollAmountKeys, payrollAmounts, payrollHourKeys, payrollHours, payrollInputTone, preparationDecimal } from "../../../../../lib/payroll-preparation";
import { getWorkspaceHrAccess, readPayrollPreparation } from "@/lib/workspace-hr.server";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const access = await getWorkspaceHrAccess();
  if (!access) return new Response("Accès refusé.", { status: 403, headers: noStore });
  const requested = new URL(request.url).searchParams.get("mois");
  if (!isHrMonth(requested)) return new Response("Mois de préparation invalide.", { status: 400, headers: noStore });

  const period = hrMonth(requested, businessDate());
  const { snapshot, error } = await readPayrollPreparation(access, period.from, true);
  if (error || !snapshot) return new Response("Impossible de générer l’export.", { status: 503, headers: noStore });

  const inputs = new Map(snapshot.inputs?.map(input => [input.employee_id, input]));
  const employment = new Map(snapshot.employment?.map(record => [record.employee_id, record]));
  const absences = Map.groupBy(snapshot.absences, absence => absence.employee_id);
  const rows = snapshot.employees.filter(employee => isEmployed(employee, period.from, period.to)).map(employee => {
    const input = inputs.get(employee.id);
    const employmentRecord = employment.get(employee.id);
    const base = payrollPreparationBase(employee, employmentRecord, input, period.from, period.to);
    const assignment = employmentRecord?.versions.at(-1) ?? employee;
    const periods = (absences.get(employee.id) ?? []).map(absence =>
      `${absenceKinds[absence.kind]} : ${absence.starts_on} au ${absence.ends_on}`).join(" | ");
    return [
      requested, employee.id, employee.first_name, employee.last_name, assignment.position, assignment.department,
      "cost_center" in assignment ? assignment.cost_center : "", employmentRecord?.cnss_number,
      employee.hired_on, employee.ended_on, payrollInputTone(input, base.amount),
      payrollPreparationIssues(employee, employmentRecord, input, period.from, period.to).join(" | "),
      ...payrollHourKeys.map(key => preparationDecimal(input?.[key])),
      ...payrollAmountKeys.map(key => preparationDecimal(key === "base_centimes" ? base.amount : input?.[key])), base.source, base.contractVersionId, periods,
    ];
  });
  const headers = [
    "Mois", "Référence salarié Mohasib", "Prénom", "Nom", "Poste", "Service", "Centre de coûts", "Numéro CNSS", "Embauche", "Fin d’emploi", "État de la saisie", "Points à vérifier",
    ...payrollHourKeys.map(key => payrollHours[key]),
    ...payrollAmountKeys.map(key => `${payrollAmounts[key]} (MAD)`), "Source de la base", "Version du contrat", "Absences enregistrées",
  ];

  return new Response(csvFile(headers, rows), {
    headers: {
      ...noStore,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="preparation-paie-${requested}.csv"`,
    },
  });
}
