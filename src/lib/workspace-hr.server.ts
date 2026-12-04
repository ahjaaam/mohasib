import "server-only";

import { isAccountApproved } from "@/lib/account-approval";
import { getPlanEntitlements } from "@/lib/plan-entitlements";
import { isRouteAvailableForPlan } from "@/lib/plan-features";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { resolveTeamContext } from "@/lib/team";
import type { EmployeeFile, HrSnapshot } from "@/lib/workspace-hr";

export async function getWorkspaceHrAccess() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const team = await resolveTeamContext(user.id);
  if (!team || team.ownerId !== user.id) return null;

  const db = createAdminClient();
  const [company, approved, entitlements] = await Promise.all([
    db.from("companies").select("id,is_suspended,subscription_status").eq("id", team.companyId).eq("user_id", user.id).maybeSingle(),
    isAccountApproved(user.id),
    getPlanEntitlements(user.id),
  ]);

  if (!company.data || !approved || company.data.is_suspended
    || !isRouteAvailableForPlan(entitlements.plan, ROUTES.PAIE)) return null;

  return { db, company: company.data.id, actor: user.id, writable: company.data.subscription_status !== "expired" };
}

export async function readPayrollPreparation(access: NonNullable<Awaited<ReturnType<typeof getWorkspaceHrAccess>>>, month: string, exporting = false) {
  const { data, error } = await access.db.rpc("read_workspace_linked_payroll_preparation", {
    p_company: access.company, p_actor: access.actor, p_month: month, p_export: exporting,
  });
  const snapshot = data as HrSnapshot | null;
  return { snapshot: snapshot && Array.isArray(snapshot.inputs) ? snapshot : null, error };
}

export async function readEmployeeFile(access: NonNullable<Awaited<ReturnType<typeof getWorkspaceHrAccess>>>, employeeId: string) {
  const { data, error } = await access.db.rpc("read_workspace_employee_file", {
    p_company: access.company, p_actor: access.actor, p_employee: employeeId,
  });
  return { file: data as EmployeeFile | null, error };
}

export async function readPayslipRegister(access: NonNullable<Awaited<ReturnType<typeof getWorkspaceHrAccess>>>, month: string) {
  const { data, error } = await access.db.rpc("read_workspace_payslip_register", {
    p_company: access.company, p_actor: access.actor, p_month: month,
  });
  const snapshot = data as HrSnapshot | null;
  return { snapshot: snapshot && Array.isArray(snapshot.payslips) ? snapshot : null, error };
}
