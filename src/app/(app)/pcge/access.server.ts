import "server-only";
import { isAccountApproved } from "@/lib/account-approval";
import { isRouteAvailableForPlan } from "@/lib/plan-features";
import { can, canEnterScope } from "@/lib/rbac";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { resolveTeamContext } from "@/lib/team";

export async function getPcgeAccess(path: string = ROUTES.PCGE) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const team = await resolveTeamContext(user.id);
  if (!team || !isRouteAvailableForPlan(team.plan, path)) return null;

  const db = createAdminClient();
  const context = { userId: user.id, companyId: team.companyId, scope: "business" as const };
  const [approved, businessScope, canRead, canCreate, company] = await Promise.all([
    isAccountApproved(user.id),
    canEnterScope(context, "business"),
    can(context, "accounting", "read"),
    can(context, "accounting", "create"),
    db.from("companies").select("is_suspended,subscription_status").eq("id", team.companyId).maybeSingle(),
  ]);
  if (!approved || !businessScope || !canRead || !company.data || company.data.is_suspended) return null;

  return { db, companyId: team.companyId, canAdd: canCreate && company.data.subscription_status !== "expired" };
}
