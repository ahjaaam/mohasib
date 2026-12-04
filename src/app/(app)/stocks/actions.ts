"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getStockAccess } from "@/lib/stocks.server";
import { translateError } from "@/lib/errors";

const quantity = z.number().min(0).max(999999999).refine(value => Number(value.toFixed(3)) === value);
const balance = z.number().min(0).max(999999999999.999);
const catalogArticle = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000),
  category: z.string().trim().max(200),
  unit: z.string().trim().max(100),
  unit_price: z.number().min(0).max(999999999999.99),
  tva_rate: z.number().min(0).max(100),
  is_active: z.boolean(),
});
const settingsSchema = z.object({
  itemId: z.uuid(),
  sku: z.string().trim().max(80),
  threshold: quantity.nullable(),
});
const movementSchema = z.object({
  id: z.uuid(),
  itemId: z.uuid(),
  kind: z.enum(["opening", "receipt", "dispatch", "return", "count", "loss"]),
  quantity,
  expectedQuantity: balance,
  note: z.string().trim().max(500),
  documentId: z.uuid().nullable(),
});
const countSchema = z.object({
  id: z.uuid(),
  lines: z.array(z.object({
    itemId: z.uuid(),
    quantity: balance.refine(value => Number(value.toFixed(3)) === value),
    expectedQuantity: balance,
  })).min(1).max(200),
});

export async function saveCatalogArticle(input: z.input<typeof catalogArticle>) {
  const parsed = catalogArticle.safeParse(input);
  if (!parsed.success) return { error: "Vérifiez le nom, le prix HT et la TVA de l’article." };
  const access = await getStockAccess();
  if (!access?.canManageCatalog) return { error: "Vous ne pouvez pas modifier le catalogue." };

  const { id, description, category, unit, ...fields } = parsed.data;
  const values = {
    ...fields,
    description: description || null,
    category: category || null,
    unit: unit || "unité",
  };
  const catalog = access.db.from("invoice_items_catalog");
  const result = id
    ? await catalog.update({ ...values, updated_at: new Date().toISOString() })
      .eq("id", id).eq("user_id", access.ownerId).is("dossier_id", null).select("id").maybeSingle()
    : await catalog.insert({ ...values, user_id: access.ownerId }).select("id").single();
  if (result.error) return { error: translateError(result.error) };
  if (!result.data) return { error: "Article indisponible." };

  revalidatePath("/stocks");
  return { error: null };
}

export async function deleteCatalogArticle(id: string) {
  if (!z.uuid().safeParse(id).success) return { error: "Article indisponible." };
  const access = await getStockAccess();
  if (!access?.canManageCatalog) return { error: "Vous ne pouvez pas modifier le catalogue." };

  const { error } = await access.db.from("invoice_items_catalog").delete()
    .eq("id", id).eq("user_id", access.ownerId).is("dossier_id", null);
  if (error) return { error: translateError(error) };

  revalidatePath("/stocks");
  return { error: null };
}

export async function saveStockSettings(input: z.input<typeof settingsSchema>) {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { error: "Vérifiez la référence et le seuil de stock." };

  const access = await getStockAccess();
  if (!access?.canWrite) return { error: "Vous ne pouvez pas modifier le stock." };

  const { db, ownerId } = access;
  const { itemId, sku, threshold } = parsed.data;
  const { data: item } = await db.from("invoice_items_catalog")
    .select("id,is_active,stock_items(catalog_item_id)")
    .eq("id", itemId).eq("user_id", ownerId).is("dossier_id", null).maybeSingle();
  if (!item || (!item.is_active && !item.stock_items)) return { error: "Article indisponible." };

  const { error } = await db.from("stock_items").upsert({
    catalog_item_id: itemId,
    owner_id: ownerId,
    sku: sku || null,
    low_stock_threshold: threshold,
  }, { onConflict: "catalog_item_id", defaultToNull: false });
  if (error?.code === "23505") return { error: "Cette référence est déjà utilisée." };
  if (error) return { error: "Impossible d’enregistrer les réglages de stock." };

  revalidatePath("/stocks");
  return { error: null };
}

const movementErrors: Record<string, string> = {
  stock_invalid_quantity: "Saisissez une quantité valide.",
  stock_item_missing: "Activez le suivi de stock pour cet article.",
  stock_document_invalid: "Le document sélectionné ne correspond pas à ce mouvement.",
  stock_opening_already_recorded: "Cet article a déjà un mouvement. Utilisez un inventaire pour corriger son stock.",
  stock_count_stale: "Le stock a changé depuis l’ouverture. Fermez puis rouvrez le formulaire pour vérifier le solde.",
  stock_insufficient: "Cette quantité dépasse le stock disponible.",
  stock_request_conflict: "Ce mouvement a déjà été enregistré. Fermez puis rouvrez le formulaire.",
  stock_loss_reason_required: "Indiquez le motif de la perte.",
  stock_count_invalid: "Vérifiez les articles et les quantités de l’inventaire.",
};

export async function saveStockMovement(input: z.input<typeof movementSchema>) {
  const parsed = movementSchema.safeParse(input);
  if (!parsed.success) return { error: "Vérifiez la quantité et les informations du mouvement." };

  const access = await getStockAccess();
  if (!access?.canWrite) return { error: "Vous ne pouvez pas enregistrer de mouvement." };

  const movement = parsed.data;
  if (movement.kind === "loss" && !movement.note) {
    return { error: movementErrors.stock_loss_reason_required };
  }
  if (movement.kind === "receipt" && movement.documentId && !access.canReadPurchases) {
    return { error: "Vous ne pouvez pas accéder à ce document d’achat." };
  }

  const { error } = await access.db.rpc("record_stock_movement", {
    p_id: movement.id,
    p_owner_id: access.ownerId,
    p_actor_id: access.userId,
    p_catalog_item_id: movement.itemId,
    p_kind: movement.kind,
    p_quantity: movement.quantity,
    p_expected_quantity: movement.expectedQuantity,
    p_note: movement.note || null,
    p_document_id: movement.documentId,
  });
  if (error) {
    if (error.message === "stock_count_stale") revalidatePath("/stocks");
    return { error: movementErrors[error.message] || "Impossible d’enregistrer le mouvement." };
  }

  revalidatePath("/stocks");
  revalidatePath("/stocks/mouvements");
  return { error: null };
}

export async function saveStockCount(input: z.input<typeof countSchema>) {
  const parsed = countSchema.safeParse(input);
  if (!parsed.success) return { error: movementErrors.stock_count_invalid };

  const access = await getStockAccess();
  if (!access?.canWrite) return { error: "Vous ne pouvez pas confirmer l’inventaire." };

  const { id, lines } = parsed.data;
  const { error } = await access.db.rpc("record_stock_count", {
    p_id: id,
    p_owner_id: access.ownerId,
    p_actor_id: access.userId,
    p_lines: lines,
  });
  if (error) {
    if (error.message === "stock_count_stale") revalidatePath("/stocks");
    return { error: movementErrors[error.message] || "Impossible de confirmer l’inventaire." };
  }

  revalidatePath("/stocks");
  revalidatePath("/stocks/mouvements");
  return { error: null };
}
