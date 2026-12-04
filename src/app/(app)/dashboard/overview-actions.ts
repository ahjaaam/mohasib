"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { businessDate } from "@/lib/finance/period";
import { ROUTES } from "@/lib/routes";
import { parseOverviewPreferences, type OverviewPreferences } from "./overview-preferences";

export async function saveOverviewPreferences(input: OverviewPreferences) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Votre session a expiré.");

  const preferences = parseOverviewPreferences(input, businessDate());
  const { error } = await supabase.from("user_preferences").upsert({
    user_id: user.id,
    overview_preferences: preferences,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) throw new Error("Impossible d’enregistrer les préférences de l’aperçu.");

  revalidatePath(ROUTES.DASHBOARD);
  return preferences;
}
