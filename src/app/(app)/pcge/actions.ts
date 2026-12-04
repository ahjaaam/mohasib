"use server";

import { revalidatePath } from "next/cache";
import { ROUTES } from "@/lib/routes";
import { getPcgeAccess } from "./access.server";
import { coreAccounts } from "./accounts";

export async function addPcgeAccount(form: FormData) {
  const access = await getPcgeAccess();
  if (!access?.canAdd) return { error: "Vous ne pouvez pas ajouter de compte comptable." };

  const rawCode = form.get("code");
  const rawLabel = form.get("label");
  const code = typeof rawCode === "string" ? rawCode.trim() : "";
  const label = typeof rawLabel === "string" ? rawLabel.trim() : "";
  if (!/^[0-9]{4,20}$/.test(code)) return { error: "Saisissez un numéro de compte de 4 à 20 chiffres." };
  if (!label || label.length > 120) return { error: "Saisissez un libellé de 1 à 120 caractères." };
  const duplicate = "Ce numéro figure déjà dans votre plan comptable.";
  if (coreAccounts.has(code)) return { error: duplicate };

  const { error } = await access.db.from("workspace_pcge_accounts").insert({ company_id: access.companyId, code, label });
  if (error) {
    return { error: error.code === "23505" ? duplicate : "Impossible d’ajouter le compte. Réessayez." };
  }

  revalidatePath(ROUTES.PCGE);
  return { code };
}
