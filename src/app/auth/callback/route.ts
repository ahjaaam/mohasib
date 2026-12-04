import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit";
import { getRequestMeta } from "@/lib/request-meta";
import { getAccountApprovalStatus } from "@/lib/account-approval";
import { resolveClientPortalRedirect } from "@/lib/team";
import { signupPackage } from "@/lib/signup-plans";
import { needsSocialOnboarding, safeAuthNext } from "@/lib/social-auth";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeAuthNext(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error) {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return NextResponse.redirect(`${origin}/auth/erreur`);
      if (needsSocialOnboarding(user)) {
        const destination = new URL("/auth/complete", origin);
        destination.searchParams.set("user_type", searchParams.get("user_type") === "fiduciaire" ? "fiduciaire" : "entrepreneur");
        destination.searchParams.set("mode", searchParams.get("mode") === "invoicing" ? "invoicing" : "full");
        const chosen = signupPackage(searchParams.get("plan"));
        if (chosen) destination.searchParams.set("plan", chosen);
        if (searchParams.get("billing") === "yearly" || searchParams.get("billing") === "monthly") destination.searchParams.set("billing", searchParams.get("billing")!);
        return NextResponse.redirect(destination);
      }
      if (user && !user.user_metadata?.invitation_token) {
        const approvalStatus = await getAccountApprovalStatus(user.id);
        if (approvalStatus === "pending" || approvalStatus === "rejected") {
          await supabase.auth.signOut();
          return NextResponse.redirect(`${origin}/en-attente`);
        }
      }
      if (user) {
        logAudit({
          userId: user.id,
          userEmail: user.email ?? null,
          action: "LOGIN",
          entityType: "session",
          entityId: user.id,
          entityLabel: user.email ?? null,
          ...getRequestMeta(request),
        }).catch(() => {});
      }
      const invitationToken = user?.user_metadata?.invitation_token;
      if (user && invitationToken && user.email) {
        const admin = createAdminClient();
        const { data: membership } = await admin.from("user_memberships")
          .select("id,user_email,role_name,dossier_id,dossier_scope,access_scope,companies(user_type)")
          .eq("invitation_token", invitationToken)
          .eq("status", "invited")
          .maybeSingle();
        if (membership?.user_email?.toLowerCase() === user.email.toLowerCase()) {
          await admin.from("user_memberships").update({
            user_id: user.id,
            status: "active",
            accepted_at: new Date().toISOString(),
            invitation_token: null,
            invitation_expires_at: null,
          }).eq("id", membership.id);
          const company = Array.isArray(membership.companies) ? membership.companies[0] : membership.companies;
          const dossierId = membership.dossier_id ?? membership.dossier_scope?.[0];
          const memberDest = membership.role_name === "client_portal" && dossierId
            ? `/comptable-pro/dossiers/${dossierId}/tableau-de-bord`
            : membership.access_scope === "comptable_pro_only"
              ? "/comptable-pro"
              : membership.access_scope === "business_only"
                ? "/tableau-de-bord"
                : company?.user_type === "fiduciaire" ? "/comptable-pro" : "/tableau-de-bord";
          return NextResponse.redirect(`${origin}${memberDest}`);
        }
      }
      if (user) {
        const clientRedirect = await resolveClientPortalRedirect(user.id);
        if (clientRedirect) return NextResponse.redirect(`${origin}${clientRedirect}`);

        const admin = createAdminClient();
        const { data: memberships } = await admin.from("user_memberships")
          .select("access_scope,role_name")
          .eq("user_id", user.id)
          .eq("status", "active");
        const collaboratorMemberships = (memberships ?? []).filter(membership => ["manager", "collaborateur"].includes(membership.role_name));
        if (collaboratorMemberships.length > 0 && collaboratorMemberships.every(membership => membership.access_scope === "comptable_pro_only")) {
          return NextResponse.redirect(`${origin}/comptable-pro`);
        }
      }
      const dest = user?.user_metadata?.user_type === "fiduciaire" ? "/comptable-pro" : next;
      return NextResponse.redirect(`${origin}${dest}`);
    }

    console.error("[auth/callback] exchangeCodeForSession failed:", error.message);
  }

  return NextResponse.redirect(`${origin}/auth/erreur`);
}
