"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toCentimes, toMinorUnits } from "@/lib/finance/money";
import { payrollAmountKeys, payrollHourKeys } from "@/lib/payroll-preparation";
import { isHrMonth } from "@/lib/workspace-hr";
import { ROUTES } from "@/lib/routes";
import { getWorkspaceHrAccess } from "@/lib/workspace-hr.server";

const employeeSchema = z.object({
  id: z.uuid(),
  revision: z.number().int().min(1).nullable(),
  first_name: z.string().trim().min(1).max(100),
  last_name: z.string().trim().min(1).max(100),
  position: z.string().trim().min(1).max(120),
  department: z.string().trim().max(120),
  hired_on: z.iso.date(),
  ended_on: z.iso.date().nullable(),
}).refine(employee => !employee.ended_on || employee.ended_on >= employee.hired_on);

const absenceSchema = z.object({
  id: z.uuid(),
  employee_id: z.uuid(),
  kind: z.enum(["leave", "unpaid", "other"]),
  starts_on: z.iso.date(),
  ends_on: z.iso.date(),
}).refine(absence => absence.ends_on >= absence.starts_on);

const denied = { error: "Vous n’avez pas accès à cette action." };
const errors: Record<string, string> = {
  hr_employee_conflict: "Cette fiche a changé. Actualisez la page avant de réessayer.",
  hr_employee_absences_outside_employment: "Les dates de la fiche doivent couvrir les absences déjà enregistrées.",
  hr_employment_version_conflict: "Une version existe déjà pour cette date. Actualisez la fiche pour la corriger.",
  hr_employment_date_invalid: "La date d’effet doit être comprise dans la période d’emploi.",
  hr_employee_versions_outside_employment: "La date d’embauche doit couvrir l’historique des contrats déjà enregistré.",
  hr_employee_missing: "Ce salarié est introuvable.",
  hr_absence_overlap: "Une absence est déjà enregistrée sur cette période.",
  hr_absence_outside_employment: "Les dates de l’absence doivent être comprises dans la période d’emploi.",
  hr_absence_missing: "Cette absence est introuvable.",
  payroll_inputs_conflict: "Cette saisie a été modifiée. Actualisez la page avant de réessayer.",
  hr_employee_outside_period: "Ce salarié n’est pas en poste pendant le mois sélectionné.",
  hr_forbidden: denied.error,
};

function finish(error: { message: string } | null) {
  if (error) return { error: errors[error.message] ?? "Impossible d’enregistrer la modification. Réessayez." };
  revalidatePath(ROUTES.PAIE);
  return { error: null };
}

export async function saveEmployee(input: unknown) {
  const parsed = employeeSchema.safeParse(input);
  if (!parsed.success) return { error: "Renseignez le prénom, le nom, le poste et des dates d’emploi valides." };
  const access = await getWorkspaceHrAccess();
  if (!access?.writable) return denied;
  const e = parsed.data;
  const { error } = await access.db.rpc("save_workspace_hr_employee", {
    p_company: access.company, p_actor: access.actor, p_id: e.id, p_revision: e.revision,
    p_first_name: e.first_name, p_last_name: e.last_name, p_position: e.position, p_department: e.department,
    p_hired_on: e.hired_on, p_ended_on: e.ended_on,
  });
  return finish(error);
}

export async function recordAbsence(input: unknown) {
  const parsed = absenceSchema.safeParse(input);
  if (!parsed.success) return { error: "Sélectionnez un salarié, un type d’absence et une période valide." };
  const access = await getWorkspaceHrAccess();
  if (!access?.writable) return denied;
  const a = parsed.data;
  const { error } = await access.db.rpc("record_workspace_hr_absence", {
    p_company: access.company, p_actor: access.actor, p_id: a.id, p_employee: a.employee_id,
    p_kind: a.kind, p_from: a.starts_on, p_to: a.ends_on,
  });
  return finish(error);
}

export async function cancelAbsence(input: unknown) {
  const parsed = z.uuid().safeParse(input);
  if (!parsed.success) return { error: "Cette absence est introuvable." };
  const access = await getWorkspaceHrAccess();
  if (!access?.writable) return denied;
  const { error } = await access.db.rpc("cancel_workspace_hr_absence", {
    p_company: access.company, p_actor: access.actor, p_id: parsed.data,
  });
  return finish(error);
}

const decimalText = z.string().trim().regex(/^(?:[0-9]{1,10}(?:[,.][0-9]{1,2})?)?$/);
const preparationSchema = z.object({
  employee: z.uuid(),
  month: z.string().refine(isHrMonth),
  revision: z.number().int().positive().nullable(),
  fields: z.object({
    base_centimes: decimalText,
    bonus_centimes: decimalText,
    commission_centimes: decimalText,
    advance_centimes: decimalText,
    regular_hours: decimalText.min(1),
    day_overtime: decimalText,
    night_overtime: decimalText,
    rest_overtime: decimalText,
    holiday_overtime: decimalText,
  }),
});

export async function savePayrollPreparation(input: unknown) {
  const parsed = preparationSchema.safeParse(input);
  if (!parsed.success) return { error: "Renseignez les heures normales, même si le total est nul. Utilisez des nombres positifs ou nuls, avec deux décimales au maximum." };
  const { employee, month, revision, fields } = parsed.data;
  const access = await getWorkspaceHrAccess();
  if (!access?.writable) return denied;

  const valueOf = (key: keyof typeof fields) => fields[key].replace(",", ".") || "0";
  const hours = payrollHourKeys.map(key => [key, Number(toMinorUnits(valueOf(key), 2))] as const);
  const amounts = payrollAmountKeys.map(key => [key,
    key === "base_centimes" && !fields[key] ? null : Number(toCentimes(valueOf(key))),
  ] as const);
  const calendarHours = new Date(`${month}-01T00:00:00Z`);
  calendarHours.setUTCMonth(calendarHours.getUTCMonth() + 1, 0);
  if (hours.reduce((sum, [, value]) => sum + value, 0) > calendarHours.getUTCDate() * 2400) {
    return { error: "Le total des heures dépasse la durée du mois." };
  }

  const { error } = await access.db.rpc("save_workspace_payroll_inputs", {
    p_company: access.company, p_actor: access.actor, p_employee: employee,
    p_month: `${month}-01`, p_revision: revision, p_values: Object.fromEntries([...hours, ...amounts]),
  });
  return finish(error);
}

const employmentVersionSchema = z.object({
  employeeId: z.uuid(),
  id: z.uuid(),
  previousId: z.uuid().nullable(),
  effective_on: z.iso.date(),
  contract_kind: z.enum(["cdi", "cdd", "seasonal", "internship"]),
  part_time: z.boolean(),
  position: z.string().trim().min(1).max(120),
  department: z.string().trim().max(120),
  cost_center: z.string().trim().max(120),
  gross: decimalText.min(1),
  contract_end_on: z.iso.date().nullable(),
  trial_end_on: z.iso.date().nullable(),
  reason: z.string().trim().min(1).max(400),
}).refine(value => [value.contract_end_on, value.trial_end_on].every(date => !date || date >= value.effective_on));

export async function saveEmploymentVersion(input: unknown) {
  const parsed = employmentVersionSchema.safeParse(input);
  if (!parsed.success) return { error: "Vérifiez le poste, le salaire brut, le motif et les dates du contrat." };
  const access = await getWorkspaceHrAccess();
  if (!access?.writable) return denied;
  const { employeeId, id, previousId, gross, ...values } = parsed.data;
  const { error } = await access.db.rpc("save_workspace_employment_version", {
    p_company: access.company, p_actor: access.actor, p_employee: employeeId, p_id: id, p_previous_id: previousId,
    p_values: { ...values, gross_monthly_centimes: Number(toCentimes(gross.replace(",", "."))) },
  });
  return finish(error);
}

const cnssProfileSchema = z.object({ employeeId: z.uuid(), number: z.string().trim().max(40) });

export async function saveEmployeeCnssNumber(input: unknown) {
  const parsed = cnssProfileSchema.safeParse(input);
  if (!parsed.success) return { error: "Vérifiez le numéro CNSS saisi." };
  const access = await getWorkspaceHrAccess();
  if (!access?.writable) return denied;
  const { error } = await access.db.rpc("save_workspace_cnss_number", {
    p_company: access.company, p_actor: access.actor, p_employee: parsed.data.employeeId, p_number: parsed.data.number || null,
  });
  return finish(error);
}
