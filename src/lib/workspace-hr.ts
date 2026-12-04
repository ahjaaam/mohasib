import type { ISODateString } from "@astryxdesign/core/Calendar";
import { addFinancialDays, isFinancialDate } from "./finance/period";
import type { PayrollInput } from "./payroll-preparation";
import { ROUTES } from "./routes";

export const hrTabs = {
  equipe: { title: "Équipe", href: ROUTES.RH_EQUIPE },
  absences: { title: "Congés et absences", href: ROUTES.RH_ABSENCES },
  disponibilites: { title: "Disponibilités", href: ROUTES.RH_DISPONIBILITES },
  paie: { title: "Préparation de la paie", href: ROUTES.PAIE },
  bulletins: { title: "Bulletins de paie", href: ROUTES.PAIE_BULLETINS },
} as const;

export type HrTab = keyof typeof hrTabs;

export const absenceKinds = {
  leave: "Congé",
  unpaid: "Congé sans solde",
  other: "Autre absence",
} as const;

export type Employee = {
  id: string;
  first_name: string;
  last_name: string;
  position: string;
  department: string;
  hired_on: string;
  ended_on: string | null;
  revision: number;
  current_assignment?: { position: string; department: string };
};

export type Absence = {
  id: string;
  employee_id: string;
  kind: keyof typeof absenceKinds;
  starts_on: string;
  ends_on: string;
};

export const contractKinds = {
  cdi: "CDI",
  cdd: "CDD",
  seasonal: "Contrat saisonnier",
  internship: "Stage",
} as const;

export type EmploymentVersion = {
  id: string;
  effective_on: string;
  revision: number;
  contract_kind: keyof typeof contractKinds;
  part_time: boolean;
  position: string;
  department: string;
  cost_center: string;
  gross_monthly_centimes: number;
  contract_end_on: string | null;
  trial_end_on: string | null;
  reason: string;
  recorded_at: string;
};

export type EmployeeFile = { employee: Employee; cnssNumber: string | null; versions: EmploymentVersion[] };

type PayrollContract = Pick<EmploymentVersion, "id" | "effective_on" | "contract_end_on" | "position" | "department" | "cost_center" | "gross_monthly_centimes">;

export type PayrollEmployment = {
  employee_id: string;
  has_cnss: boolean;
  cnss_number: string | null;
  versions: PayrollContract[];
};

export type ArchivedPayslip = {
  id: string;
  employee_id: string;
  version: number;
  archived_at: string;
  correction_reason: string | null;
};

export type HrSnapshot = {
  employees: Employee[];
  absences: Absence[];
  inputs?: PayrollInput[];
  employment?: PayrollEmployment[];
  payslips?: ArchivedPayslip[];
};

export function hasContractCoverage(employee: Employee, employment: PayrollEmployment | undefined, from: string, to: string) {
  const versions = employment?.versions ?? [];
  let coveredThrough = addFinancialDays(employee.hired_on > from ? employee.hired_on : from, -1);
  const end = employee.ended_on && employee.ended_on < to ? employee.ended_on : to;
  for (const [index, version] of versions.entries()) {
    if (version.effective_on > addFinancialDays(coveredThrough, 1)) break;
    const next = versions[index + 1];
    const boundary = next ? addFinancialDays(next.effective_on, -1) : end;
    const versionEnd = version.contract_end_on && version.contract_end_on < boundary ? version.contract_end_on : boundary;
    if (versionEnd > coveredThrough) coveredThrough = versionEnd;
  }
  return coveredThrough >= end;
}

export function payrollContractBasis(employee: Employee, employment: PayrollEmployment | undefined, from: string, to: string) {
  const versions = employment?.versions ?? [];
  const contract = versions[0];
  if (versions.length !== 1 || !contract || employee.hired_on > from || (employee.ended_on && employee.ended_on < to)
    || contract.effective_on > from || (contract.contract_end_on && contract.contract_end_on < to)) return null;
  return contract;
}

export function payrollPreparationBase(
  employee: Employee, employment: PayrollEmployment | undefined, input: PayrollInput | undefined, from: string, to: string,
) {
  const contract = payrollContractBasis(employee, employment, from, to);
  const declared = input?.base_centimes ?? null;
  const amount = declared ?? contract?.gross_monthly_centimes ?? null;
  const source = declared !== null ? "Base saisie" : contract ? "Base contractuelle" : "Base à renseigner";
  return { amount, source, contractVersionId: declared === null ? contract?.id : undefined };
}

export function employeeName(employee: Employee) {
  return `${employee.first_name} ${employee.last_name}`;
}

export function isEmployed(employee: Employee, from: string, to = from) {
  return employee.hired_on <= to && (!employee.ended_on || employee.ended_on >= from);
}

export function isHrMonth(value: unknown): value is string {
  return typeof value === "string" && isFinancialDate(`${value}-01`) && value > "0001-01" && value < "9999-12";
}

export function hrMonth(requested: string | undefined, today: string) {
  const from = isHrMonth(requested)
    ? `${requested}-01`
    : `${today.slice(0, 7)}-01`;
  const next = addFinancialDays(from, 32).slice(0, 7);
  const to = addFinancialDays(`${next}-01`, -1);
  return { from, to, previous: addFinancialDays(from, -1).slice(0, 7), next };
}

export function hrHref(tab: HrTab, period?: { month: string; employee?: string } | { date: string }) {
  const href = hrTabs[tab].href;
  if (!period) return href;
  const query = new URLSearchParams(period);
  return `${href}${href.includes("?") ? "&" : "?"}${query}`;
}

export function hrInputDate(date: string): ISODateString | undefined {
  return isFinancialDate(date) ? date as ISODateString : undefined;
}
