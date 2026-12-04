import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendLeadNotification } from "@/lib/lead-notifications";
import { ONBOARDING_IDLE_MS, ONBOARDING_STEPS } from "@/lib/onboarding";
import { appUrl } from "@/lib/public-urls";

type StalledAttempt = { id: string; step: number; updated_at: string; profile: {
  full_name: string; email: string; phone: string; company?: string;
  requested_package?: string; billing_period?: string; role?: string;
  organization_size?: string; monthly_volume?: string; needs?: string[]; other_need?: string;
} };

export async function notifyStalledOnboarding() {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("claim_stalled_onboarding");
  if (error) throw new Error("Impossible de récupérer les inscriptions interrompues.");
  let sent = 0;
  for (const attempt of (data ?? []) as StalledAttempt[]) {
    try {
      // A visitor may have resumed or completed since the batch was claimed.
      const { data: current, error: readError } = await admin.from("onboarding_attempts")
        .select("completed_at,updated_at").eq("id", attempt.id).single();
      if (readError) throw readError;
      if (!current || current.completed_at || Date.parse(current.updated_at) > Date.now() - ONBOARDING_IDLE_MS) continue;
      const p = attempt.profile;
      const result = await sendLeadNotification({
        kind: "onboarding", fullName: p.full_name, email: p.email, phone: p.phone, company: p.company,
        source: "Inscription non terminée · au moins 30 min d’inactivité",
        subject: `Étape ${attempt.step}/3 · ${ONBOARDING_STEPS[attempt.step - 1]}`,
        message: [
          `Dernière activité : ${new Date(attempt.updated_at).toLocaleString("fr-MA", { timeZone: "Africa/Casablanca" })}`,
          `Étape atteinte : ${ONBOARDING_STEPS[attempt.step - 1]}`,
          `Formule : ${p.requested_package || "Pas encore choisie"} (${p.billing_period === "yearly" ? "annuel" : "mensuel"})`,
          p.role && `Rôle : ${p.role}`, p.organization_size && `Taille : ${p.organization_size}`,
          p.monthly_volume && `Documents/mois : ${p.monthly_volume}`,
          p.needs?.length && `Besoins : ${p.needs.join(", ")}`, p.other_need,
        ].filter(Boolean).join("\n"),
        link: appUrl("/admin/onboarding"), idempotencyKey: `onboarding-stalled/${attempt.id}`,
      });
      if (!result.skipped) {
        const { error: updateError } = await admin.from("onboarding_attempts").update({ notified_at: new Date().toISOString() }).eq("id", attempt.id);
        if (updateError) throw updateError;
        sent++;
      }
    } catch (error) {
      console.error("[onboarding] Notification failed", error instanceof Error ? error.message : "unknown");
    }
  }
  return { sent };
}
