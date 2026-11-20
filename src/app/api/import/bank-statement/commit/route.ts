import { z } from "zod";
import { authorizePermission } from "@/lib/api-permissions";
import { requirePlanFeature } from "@/lib/api-plan";
import { resolveAccountOwnerId } from "@/lib/account-owner";
import { verifyBankImportBalances } from "@/lib/bank-import-verification";
import { createClient } from "@/lib/supabase/server";

const statementImport = z.object({
  dossierId: z.uuid().nullish(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  currency: z.literal("MAD"),
  opening: z.string().max(18),
  closing: z.string().max(18),
  closingDate: z.iso.date(),
  accountKey: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  resolutionNote: z.string().trim().max(500).nullish(),
  rows: z.array(z.object({
    date: z.iso.date(),
    description: z.string().trim().min(1).max(1000),
    amount: z.number(),
    category: z.string().max(160).nullable(),
    reference: z.string().max(300).nullable(),
    balance: z.number().nullable(),
  })).max(5000),
});

export async function POST(request: Request) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return Response.json({ error: "Connexion requise." }, { status: 401 });
  const parsed = statementImport.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Le relevé ou certains mouvements sont invalides. Seul le MAD est accepté." }, { status: 400 });
  const data = parsed.data;
  const plan = await requirePlanFeature("bank_import");
  if (plan.response) return plan.response;
  const access = await authorizePermission("accounting", "create", { dossierId: data.dossierId });
  if (access.response) return access.response;
  if (verifyBankImportBalances(data.opening, data.closing, data.closingDate, data.rows).kind !== "balanced") {
    return Response.json({ error: "Le solde d’ouverture et les mouvements doivent correspondre exactement au solde de clôture." }, { status: 422 });
  }
  const { data: result, error } = await db.rpc("commit_verified_bank_statement", {
    p_owner: await resolveAccountOwnerId(user.id),
    p_dossier: data.dossierId ?? null,
    p_fingerprint: data.fingerprint,
    p_opening: data.opening.replace(",", "."),
    p_closing: data.closing.replace(",", "."),
    p_closing_date: data.closingDate,
    p_account_key: data.accountKey,
    p_resolution_note: data.resolutionNote ?? null,
    p_rows: data.rows,
  });
  if (error) {
    const messages: Record<string, string> = {
      bank_statement_already_imported: "Ce fichier a déjà été importé avec d’autres données.",
      bank_import_balance_mismatch: "Le relevé présente un écart de solde.",
      period_locked: "Le relevé contient des mouvements dans une période verrouillée.",
    };
    return Response.json({ error: messages[error.message] ?? "Le relevé n’a pas pu être enregistré." }, { status: 409 });
  }
  return Response.json(result);
}
