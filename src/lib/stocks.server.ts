import "server-only";
import { cache } from "react";
import { isAccountApproved } from "@/lib/account-approval";
import { isFreePlan } from "@/lib/plan-features";
import { can } from "@/lib/rbac";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { resolveTeamContext } from "@/lib/team";

export const getStockAccess = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const team = await resolveTeamContext(user.id);
  if (!team) return null;

  const db = createAdminClient();
  const context = { userId: user.id, companyId: team.companyId, scope: "business" as const };
  const [approved, read, update, purchases, settings, account] = await Promise.all([
    isAccountApproved(user.id),
    can(context, "invoice", "read"),
    can(context, "invoice", "update"),
    can(context, "document", "read"),
    can(context, "settings", "update"),
    db.from("companies").select("is_suspended,subscription_status").eq("id", team.companyId).single(),
  ]);
  if (!approved || !read || !account.data || account.data.is_suspended) return null;

  return {
    db,
    userId: user.id,
    ownerId: team.ownerId,
    hasStock: !isFreePlan(team.plan),
    canWrite: !isFreePlan(team.plan) && update && account.data.subscription_status !== "expired",
    canReadPurchases: purchases,
    canManageCatalog: settings && user.id === team.ownerId,
  };
});
