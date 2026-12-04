import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAccountApprovalStatus } from "@/lib/account-approval";
import { needsSocialOnboarding } from "@/lib/social-auth";

const profileSchema = z.object({
  onboarding_attempt_id: z.uuid().optional(),
  requested_package: z.enum(["free", "essentiel", "business", "custom"]).optional(),
  billing_period: z.enum(["monthly", "yearly"]).optional(),
  full_name: z.string().trim().min(1).max(200),
  company: z.string().trim().max(200),
  phone: z.string().trim().min(5).max(40),
  user_type: z.enum(["entrepreneur", "fiduciaire"]),
  account_mode: z.enum(["full", "invoicing"]),
  role: z.string().trim().max(200),
  organization_size: z.string().trim().max(50),
  monthly_volume: z.string().trim().max(50),
  needs: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
  other_need: z.string().trim().max(1000),
}).refine(profile => profile.account_mode !== "invoicing" || profile.user_type === "entrepreneur")
  .refine(profile => profile.account_mode !== "full" || (profile.role && profile.organization_size && profile.monthly_volume))
  .refine(profile => !profile.requested_package || (profile.user_type === "fiduciaire" ? profile.requested_package === "custom" : (profile.requested_package === "free") === (profile.account_mode === "invoicing")))
  .refine(profile => !profile.needs.includes("Autre") || profile.other_need);

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Origine invalide." }, { status: 403 });
  }
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Connectez-vous pour continuer." }, { status: 401 });
  if (!needsSocialOnboarding(user)) return NextResponse.json({ error: "Profil déjà complété." }, { status: 409 });

  const parsed = profileSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Complétez les informations de votre profil et de votre activité." }, { status: 400 });

  const admin = createAdminClient();
  const { error } = await admin.rpc("complete_social_signup", { p_user_id: user.id, p_profile: parsed.data });
  if (error) {
    console.error("[auth/complete] profile persistence failed:", error.code);
    return NextResponse.json({ error: "Impossible d’enregistrer votre profil. Réessayez." }, { status: 500 });
  }
  const status = await getAccountApprovalStatus(user.id);
  if (status === "pending" || status === "rejected") {
    await supabase.auth.signOut();
    return NextResponse.json({ redirectTo: "/en-attente" });
  }
  // Refresh the session so middleware sees the saved onboarding marker.
  const { error: refreshError } = await supabase.auth.refreshSession();
  if (refreshError) return NextResponse.json({ redirectTo: "/connexion" });
  return NextResponse.json({ redirectTo: parsed.data.user_type === "fiduciaire" ? "/comptable-pro" : "/factures" });
}
