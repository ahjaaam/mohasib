"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getInvoiceNumberPrefix, getNextInvoiceDocumentNumber } from "@/lib/document-numbers";
import { translateError } from "@/lib/errors";
import { businessDate } from "@/lib/finance/period";
import { INVOICE_VAT_TREATMENTS } from "@/lib/invoice-vat-treatment";
import {
  canReadProjectLink, findProject, getProjectAccess, getProjectLinkOptions, projectAssignees, projectTargetExists,
} from "@/lib/projects.server";
import { ROUTES } from "@/lib/routes";

const idSchema = z.uuid();
const dateSchema = z.iso.date().nullable();
const amount = (digits: number) => z.number().nonnegative().lt(10 ** digits)
  .refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 0.0002);
const statusSchema = z.enum(["draft", "in_progress", "closed"]);
const kindSchema = z.enum(["client", "supplier", "invoice", "quote", "purchase_order"]);
const projectSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000),
  status: statusSchema,
  billing_mode: z.enum(["time_and_materials", "fixed_fee"]),
  deadline: dateSchema,
  estimate: amount(10).nullable(),
  remaining_cost_estimate: amount(10).nullable(),
  assignee_id: idSchema.nullable(),
});
const entrySchema = z.object({
  id: idSchema.optional(),
  kind: z.enum(["task", "time", "expense", "milestone"]),
  title: z.string().trim().min(1).max(160),
  entry_date: dateSchema,
  hours: amount(5).nullable(),
  cost: amount(10),
  billable_value: amount(10),
  completed: z.boolean(),
  assignee_id: idSchema.nullable(),
  estimated_hours: amount(5).nullable(),
  is_blocked: z.boolean(),
}).refine(entry => entry.kind === "time" ? (entry.hours ?? 0) > 0 : entry.hours === null)
  .refine(entry => entry.kind === "task" || entry.kind === "milestone"
    || (entry.entry_date !== null && !entry.completed && !entry.assignee_id && entry.estimated_hours === null && !entry.is_blocked));

const denied = { error: "Vous n’avez pas accès à cette action." };
const saveFailed = { error: "Impossible d’enregistrer la modification. Réessayez." };
const missingProject = { error: "Ce projet est introuvable." };

function projectRecordError(error: { message: string; code: string }) {
  if (error.message === "project_entry_already_billed") {
    return { error: "Ce poste figure sur une facture. Son montant ne peut pas être inférieur au montant déjà réservé ou facturé." };
  }
  if (error.message === "project_invoice_link_immutable") {
    return { error: "Cette facture a été créée depuis le projet. Son lien est conservé avec les lignes facturées." };
  }
  if (error.code === "23503" && error.message.includes("workspace_project_invoice_lines")) {
    return { error: "Ce poste figure sur une facture. Il est conservé dans l’historique du projet." };
  }
  return saveFailed;
}

function refreshProject(id: string) {
  revalidatePath(ROUTES.PROJECTS);
  revalidatePath(ROUTES.PROJECT(id));
  return { id };
}

export async function saveProject(input: unknown) {
  const parsed = projectSchema.safeParse(input);
  if (!parsed.success) return { error: "Vérifiez le nom, l’échéance et l’estimation. Les montants doivent être positifs ou nuls et comporter au plus deux décimales." };

  const { id, assignee_id, ...project } = parsed.data;
  const access = await getProjectAccess();
  if (!access || (id ? !access.canUpdate : !access.canCreate)) return denied;

  try {
    if (!id && assignee_id && !(await projectAssignees(access)).some(member => member.value === assignee_id)) {
      return { error: "Choisissez un membre actif de l’équipe." };
    }
    const { db, team } = access;
    const query = id
      ? db.from("workspace_projects").update(project).eq("id", id).eq("company_id", team.companyId)
      : db.from("workspace_projects").insert({ ...project, assignee_id, company_id: team.companyId });
    const { data, error } = await query.select("id").single();
    if (error || !data) return saveFailed;
    return refreshProject(data.id);
  } catch {
    return saveFailed;
  }
}

async function editableProject(id: string) {
  const access = await getProjectAccess();
  if (!access?.canUpdate || !idSchema.safeParse(id).success) return { error: denied.error };
  const project = await findProject(access, id);
  if (!project) return { error: missingProject.error };
  return { access };
}

export async function assignProject(projectId: string, assigneeId: string | null) {
  if (!idSchema.nullable().safeParse(assigneeId).success) return denied;
  try {
    const { access, error } = await editableProject(projectId);
    if (!access) return { error };
    if (assigneeId && !(await projectAssignees(access)).some(member => member.value === assigneeId)) {
      return { error: "Choisissez un membre actif de l’équipe." };
    }
    const result = await access.db.from("workspace_projects").update({ assignee_id: assigneeId })
      .eq("id", projectId).eq("company_id", access.team.companyId).select("id").single();
    return result.error ? projectRecordError(result.error) : refreshProject(projectId);
  } catch {
    return saveFailed;
  }
}

export async function saveProjectEntry(projectId: string, input: unknown) {
  const parsed = entrySchema.safeParse(input);
  if (!parsed.success) return { error: "Vérifiez le libellé, la date et les montants. Pour le temps passé, saisissez un nombre d’heures supérieur à zéro." };

  try {
    const { access, error } = await editableProject(projectId);
    if (!access) return { error };
    const { id, kind, completed, ...entry } = parsed.data;
    const table = access.db.from("workspace_project_entries");
    if (entry.assignee_id && !(await projectAssignees(access)).some(member => member.value === entry.assignee_id)) {
      const prior = id ? await table.select("assignee_id").eq("project_id", projectId).eq("id", id).maybeSingle() : null;
      if (prior?.data?.assignee_id !== entry.assignee_id) return { error: "Choisissez un membre actif de l’équipe." };
    }
    const query = id
      ? table.update(entry).eq("project_id", projectId).eq("id", id).eq("kind", kind)
      : table.insert({ ...entry, kind, completed, project_id: projectId });
    const result = await query.select("id").single();
    return result.error ? projectRecordError(result.error) : refreshProject(projectId);
  } catch {
    return saveFailed;
  }
}

export async function completeProjectCheckpoint(projectId: string, entryId: string, completed: boolean) {
  if (!idSchema.safeParse(entryId).success || typeof completed !== "boolean") return saveFailed;
  try {
    const { access, error } = await editableProject(projectId);
    if (!access) return { error };
    const result = await access.db.from("workspace_project_entries").update(completed ? { completed, is_blocked: false } : { completed })
      .eq("project_id", projectId).eq("id", entryId).in("kind", ["task", "milestone"]).select("id").single();
    return result.error ? projectRecordError(result.error) : refreshProject(projectId);
  } catch {
    return saveFailed;
  }
}

export async function removeProjectRecord(projectId: string, recordId: string, section: "entries" | "links") {
  if (!idSchema.safeParse(recordId).success || (section !== "entries" && section !== "links")) return saveFailed;
  try {
    const { access, error } = await editableProject(projectId);
    if (!access) return { error };
    const table = section === "entries" ? "workspace_project_entries" : "workspace_project_links";
    const query = access.db.from(table).delete().eq("project_id", projectId).eq("id", recordId);
    if (section === "links" && !access.canReadPurchases) query.in("kind", ["client", "quote", "invoice"]);
    const result = await query.select("id").single();
    return result.error ? projectRecordError(result.error) : refreshProject(projectId);
  } catch {
    return saveFailed;
  }
}

export async function searchProjectLinks(projectId: string, kind: unknown, search: unknown) {
  const parsedKind = kindSchema.safeParse(kind);
  if (!parsedKind.success || typeof search !== "string" || search.length > 150) return { options: [], error: "Recherche invalide." };
  try {
    const { access, error } = await editableProject(projectId);
    if (!access) return { options: [], error };
    if (!canReadProjectLink(access, parsedKind.data)) return { options: [], ...denied };
    return { options: await getProjectLinkOptions(access, parsedKind.data, search.trim()) };
  } catch {
    return { options: [], error: "Impossible de charger les résultats. Réessayez." };
  }
}

export async function linkProjectRecord(projectId: string, kind: unknown, targetId: string) {
  const parsedKind = kindSchema.safeParse(kind);
  if (!parsedKind.success || !idSchema.safeParse(targetId).success) return { error: "Sélectionnez un élément à lier." };
  try {
    const { access, error } = await editableProject(projectId);
    if (!access) return { error };
    if (!canReadProjectLink(access, parsedKind.data)) return denied;
    if (!(await projectTargetExists(access, parsedKind.data, targetId))) return { error: "Cet élément est introuvable." };

    const result = await access.db.from("workspace_project_links").upsert(
      { project_id: projectId, kind: parsedKind.data, target_id: targetId },
      { onConflict: "project_id,kind,target_id", ignoreDuplicates: true },
    );
    if (result.error?.code === "23505") return { error: "Cette facture est déjà liée à un autre projet." };
    return result.error ? projectRecordError(result.error) : refreshProject(projectId);
  } catch {
    return saveFailed;
  }
}


export async function approveProjectEntry(projectId: string, entryId: string, approved: boolean) {
  if (!idSchema.safeParse(entryId).success || typeof approved !== "boolean") return saveFailed;
  try {
    const { access, error } = await editableProject(projectId);
    if (!access) return { error };
    const result = await access.db.from("workspace_project_entries")
      .update({ approved_for_billing: approved, billing_approved_at: approved ? new Date().toISOString() : null,
        billing_approved_by: approved ? access.userId : null })
      .eq("project_id", projectId).eq("id", entryId).gt("billable_value", 0).or("kind.in.(time,expense),completed.eq.true").select("id").single();
    return result.error ? projectRecordError(result.error) : refreshProject(projectId);
  } catch {
    return saveFailed;
  }
}

const billingDraftSchema = z.object({
  projectId: idSchema,
  customerId: idSchema,
  requestId: idSchema,
  taxRate: amount(3).max(100),
  vatTreatment: z.enum(INVOICE_VAT_TREATMENTS).nullable(),
  lines: z.array(z.object({ entry_id: idSchema, amount: amount(10).refine(value => value > 0) })).min(1).max(100),
}).refine(input => (input.taxRate === 0) === Boolean(input.vatTreatment));

const billingErrors: Record<string, string> = {
  project_billing_project_unavailable: "La facturation est indisponible pour ce projet.",
  project_billing_client_required: "Sélectionnez un client lié au projet.",
  project_billing_manual_invoices: "Ce projet contient déjà une facture liée manuellement. La création depuis les postes est indisponible afin d’éviter une double facturation.",
  project_billing_invalid_lines: "Les postes sélectionnés ont changé. Actualisez la fiche et vérifiez leur validation.",
  project_billing_amount_changed: "Un montant dépasse le solde disponible. Actualisez la fiche et vérifiez les postes sélectionnés.",
};

export async function createProjectInvoiceDraft(input: unknown) {
  const parsed = billingDraftSchema.safeParse(input);
  if (!parsed.success) return { error: "Vérifiez le client, la TVA et les montants des postes à facturer." };
  const { projectId, customerId, requestId, taxRate, vatTreatment, lines } = parsed.data;

  try {
    const access = await getProjectAccess();
    if (!access?.canCreate) return denied;
    const { db, team } = access;
    const today = businessDate();
    const prefix = await getInvoiceNumberPrefix(db, { userId: team.ownerId });

    for (let attempt = 0; attempt < 3; attempt++) {
      const number = await getNextInvoiceDocumentNumber(db, { prefix, userId: team.ownerId, year: Number(today.slice(0, 4)) });
      const { data, error } = await db.rpc("create_project_invoice_draft", {
        p_company_id: team.companyId, p_project_id: projectId, p_customer_id: customerId,
        p_request_id: requestId, p_number: number, p_today: today, p_tax_rate: taxRate,
        p_vat_treatment: vatTreatment, p_lines: lines,
      });
      if (!error && typeof data === "string") {
        revalidatePath(ROUTES.FACTURES);
        refreshProject(projectId);
        return { id: data };
      }
      if (error?.code === "23505" && error.message.includes("idx_invoices_number")) continue;
      return { error: billingErrors[error?.message ?? ""] ?? translateError(error) };
    }
    return { error: "Impossible de réserver un numéro de facture. Réessayez." };
  } catch {
    return { error: "Impossible de créer le brouillon. Réessayez." };
  }
}


export async function deleteProjectInvoiceDraft(projectId: string, invoiceId: string) {
  if (!idSchema.safeParse(projectId).success || !idSchema.safeParse(invoiceId).success) return denied;
  try {
    const access = await getProjectAccess();
    if (!access?.canDeleteInvoice) return denied;
    const project = await findProject(access, projectId);
    if (!project) return missingProject;
    const result = await access.db.from("invoices").delete().eq("id", invoiceId)
      .eq("project_billing_project_id", project.id).eq("user_id", access.team.ownerId).is("dossier_id", null)
      .eq("status", "draft").select("id").maybeSingle();
    if (result.error) return saveFailed;
    if (!result.data) return { error: "Ce brouillon est introuvable ou a déjà été émis." };
    revalidatePath(ROUTES.FACTURES);
    revalidatePath(ROUTES.FACTURE_DETAIL(invoiceId));
    return refreshProject(projectId);
  } catch {
    return saveFailed;
  }
}
