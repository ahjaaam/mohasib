import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { isAccountApproved } from "@/lib/account-approval";
import { isRouteAvailableForPlan } from "@/lib/plan-features";
import { can, getMembershipForContext } from "@/lib/rbac";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { resolveTeamContext } from "@/lib/team";

export const getTreasuryAccess = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { kind: "anonymous" } as const;

  const team = await resolveTeamContext(user.id);
  if (!team || !isRouteAvailableForPlan(team.plan, "/tresorerie")) return { kind: "forbidden" } as const;

  const db = createAdminClient();
  const context = { userId: user.id, companyId: team.companyId, scope: "business" as const };
  const [approved, membership, read, write, account] = await Promise.all([
    isAccountApproved(user.id),
    user.id === team.ownerId ? null : getMembershipForContext(context),
    can(context, "accounting", "read"),
    can(context, "accounting", "create"),
    db.from("companies").select("is_suspended,subscription_status").eq("id", team.companyId).single(),
  ]);
  const memberCanEnter = membership?.status === "active" && membership.role_name !== "client_portal"
    && membership.access_scope !== "comptable_pro_only";
  if (!approved || !read || !account.data || account.data.is_suspended
    || (user.id !== team.ownerId && !memberCanEnter)) return { kind: "forbidden" } as const;

  return {
    kind: "allowed",
    db,
    supabase,
    userId: user.id,
    companyId: team.companyId,
    ownerId: team.ownerId,
    canWrite: write && account.data.subscription_status !== "expired",
  } as const;
});

export async function requireTreasuryAccess() {
  const access = await getTreasuryAccess();
  if (access.kind === "anonymous") redirect("/connexion");
  if (access.kind !== "allowed") redirect("/factures");
  return access;
}
