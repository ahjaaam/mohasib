import { type Employee, type PayrollEmployment, isEmployed, payrollPreparationBase, hasContractCoverage } from "./workspace-hr";
import type { PayrollInput } from "./payroll-preparation";

export const PAYSLIP_MAX_BYTES = 4 * 1024 * 1024;
export const PAYSLIP_BUCKET = "workspace-payslips";

export function payslipStoragePath(company: string, id: string) {
  return `${company}/${id}.pdf`;
}

export function payrollPreparationIssues(
  employee: Employee, employment: PayrollEmployment | undefined, input: PayrollInput | undefined, from: string, to: string,
) {
  if (!isEmployed(employee, from, to)) return ["Hors période d’emploi"];
  const issues: string[] = [];
  if (!employment?.has_cnss) issues.push("Numéro CNSS manquant");
  if (!hasContractCoverage(employee, employment, from, to)) issues.push("Contrat manquant ou couverture à vérifier");
  if (!input) issues.push("Variables du mois à saisir");
  if (payrollPreparationBase(employee, employment, input, from, to).amount === null) {
    issues.push("Base du mois à confirmer");
  }
  return issues;
}
