"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "../../../lib/supabase/server";
import { taskInput, type TaskInput } from "../../../lib/dashboard-tasks";

export async function addDashboardTask(input: TaskInput) {
  const parsed = taskInput.safeParse(input);
  if (!parsed.success) return { error: "Renseignez un nom (160 caractères maximum) et une date valide." };
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { error: "Connectez-vous pour ajouter une tâche." };
  const values = { ...parsed.data, user_id: user.id };
  const { error } = await db.from("dashboard_tasks").insert(values);
  if (error) {
    if (error.code !== "23505") return { error: "Impossible d’enregistrer la tâche. Réessayez." };
    // A retry with the same ID succeeds only for this user's identical task.
    let query = db.from("dashboard_tasks").select("id").match({ id: values.id, user_id: user.id, title: values.title, description: values.description });
    query = values.due_date ? query.eq("due_date", values.due_date) : query.is("due_date", null);
    if (!(await query.maybeSingle()).data) return { error: "Impossible d’enregistrer la tâche. Réessayez." };
  }
  revalidatePath("/tableau-de-bord");
  return { success: true };
}

export async function setDashboardTaskCompleted(id: string, completed: boolean) {
  if (!z.uuid().safeParse(id).success || typeof completed !== "boolean") return { error: "Tâche invalide." };
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { error: "Connectez-vous pour modifier une tâche." };
  const { data, error } = await db.from("dashboard_tasks").update({ completed_at: completed ? new Date().toISOString() : null })
    .eq("user_id", user.id).eq("id", id).select("id").maybeSingle();
  if (error || !data) return { error: "Impossible de modifier la tâche. Réessayez." };
  revalidatePath("/tableau-de-bord");
  return { success: true };
}
