import "server-only";

import { cache } from "react";
import { isAccountApproved } from "@/lib/account-approval";
import { visibleDocumentAreas } from "@/lib/document-area";
import { isInvoiceBookableStatus } from "@/lib/invoice-accounting-lifecycle";
import { projectBilling, type ProjectAllocation } from "@/lib/project-billing";
import { isRouteAvailableForPlan } from "@/lib/plan-features";
import {
  PROJECT_LINK_LABELS, projectFinances, type Project, type ProjectEntry,
  type ProjectInvoice, type ProjectLink, type ProjectLinkKind, type ProjectOption,
} from "@/lib/projects";
import { can, getMembershipForContext } from "@/lib/rbac";
import { ROUTES } from "@/lib/routes";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { resolveTeamContext } from "@/lib/team";
import { formatCurrency, INVOICE_STATUS_LABELS } from "@/lib/utils";

export const getProjectAccess = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const team = await resolveTeamContext(user.id);
  if (!team || !isRouteAvailableForPlan(team.plan, ROUTES.PROJECTS)) return null;

  const db = createAdminClient();
  const context = { userId: user.id, companyId: team.companyId, scope: "business" as const };
  const [approved, read, create, update, removeInvoice, purchases, account, membership] = await Promise.all([
    isAccountApproved(user.id),
    can(context, "invoice", "read"),
    can(context, "invoice", "create"),
    can(context, "invoice", "update"),
    can(context, "invoice", "delete"),
    can(context, "document", "read"),
    db.from("companies").select("is_suspended,subscription_status").eq("id", team.companyId).single(),
    user.id === team.ownerId ? null : getMembershipForContext(context),
  ]);
  if (!approved || !read || !account.data || account.data.is_suspended) return null;
  if (user.id !== team.ownerId && (!membership || membership.status !== "active"
    || membership.access_scope === "comptable_pro_only" || membership.role_name === "client_portal")) return null;

  const writable = account.data.subscription_status !== "expired";
  return { db, team, userId: user.id, canCreate: writable && create, canUpdate: writable && update, canDeleteInvoice: writable && removeInvoice, canReadPurchases: purchases };
});

type ProjectAccess = NonNullable<Awaited<ReturnType<typeof getProjectAccess>>>;
type StoredLink = Pick<ProjectLink, "id" | "kind"> & { target_id: string };

const PROJECT_COLUMNS = "id,name,description,status,assignee_id,deadline,estimate,billing_mode,remaining_cost_estimate";
const INVOICE_COLUMNS = "id,invoice_number,invoice_type,status,devis_status,currency,subtotal,discount_amount,client_id,linked_invoice_id,project_billing_project_id";
const PAGE_SIZE = 250;

async function readPages<T>(load: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await load(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    all.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return all;
  }
}

export function loadProjects({ db, team }: ProjectAccess) {
  return readPages<Project>((from, to) => db.from("workspace_projects").select(PROJECT_COLUMNS)
    .eq("company_id", team.companyId).order("created_at", { ascending: false }).order("id")
    .range(from, to).returns<Project[]>());
}

export async function findProject({ db, team }: ProjectAccess, id: string) {
  const { data, error } = await db.from("workspace_projects").select(PROJECT_COLUMNS)
    .eq("id", id).eq("company_id", team.companyId).maybeSingle<Project>();
  if (error) throw error;
  return data;
}

export async function projectAssignees({ db, team }: ProjectAccess): Promise<ProjectOption[]> {
  const members = await readPages<{ user_id: string; user_email: string | null }>((from, to) =>
    db.from("user_memberships").select("user_id,user_email").eq("company_id", team.companyId)
      .eq("status", "active").neq("role_name", "client_portal")
      .or("access_scope.is.null,access_scope.neq.comptable_pro_only")
      .not("user_id", "is", null).order("id").range(from, to));
  const options = new Map([[team.ownerId, team.ownerName]]);
  for (const member of members) {
    if (!options.has(member.user_id)) options.set(member.user_id, member.user_email || "Membre de l’équipe");
  }
  return Array.from(options, ([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr-MA"));
}

export function canReadProjectLink(access: ProjectAccess, kind: ProjectLinkKind) {
  return (kind !== "supplier" && kind !== "purchase_order") || access.canReadPurchases;
}

function salesDocuments({ db, team }: Pick<ProjectAccess, "db" | "team">) {
  return db.from("invoices").select(INVOICE_COLUMNS)
    .eq("user_id", team.ownerId).is("dossier_id", null);
}

function projectLinkTargets({ db, team }: ProjectAccess, kind: ProjectLinkKind) {
  switch (kind) {
    case "client":
      return db.from("clients").select("id,name").eq("user_id", team.ownerId).is("dossier_id", null);
    case "supplier":
      return db.from("supplier_contacts").select("id,name").eq("user_id", team.ownerId);
    case "purchase_order":
      return db.from("receipts").select("id,file_name").eq("user_id", team.ownerId).is("dossier_id", null)
        .in("document_area", visibleDocumentAreas("purchases")).eq("ocr_data->>document_type", "purchase_order");
    case "invoice":
      return salesDocuments({ db, team }).or("invoice_type.is.null,invoice_type.eq.facture");
    case "quote":
      return salesDocuments({ db, team }).eq("invoice_type", "devis");
  }
}

type LinkTarget = { id: string; name?: string; file_name?: string } & Partial<ProjectInvoice>;

function targetName(kind: ProjectLinkKind, row: LinkTarget) {
  return row.name || row.invoice_number || row.file_name || PROJECT_LINK_LABELS[kind];
}

export async function getProjectLinkOptions(access: ProjectAccess, kind: ProjectLinkKind, search: string) {
  const nameColumn = { client: "name", supplier: "name", invoice: "invoice_number", quote: "invoice_number", purchase_order: "file_name" }[kind];
  const query = projectLinkTargets(access, kind);
  if (search) query.ilike(nameColumn, `%${search.replace(/[\\%_]/g, "\\$&")}%`);
  const { data, error } = await query.order(nameColumn).order("id").limit(50).returns<LinkTarget[]>();
  if (error) throw error;
  return data.map(row => ({ value: row.id, label: targetName(kind, row) }));
}

export async function projectTargetExists(access: ProjectAccess, kind: ProjectLinkKind, id: string) {
  const { data, error } = await projectLinkTargets(access, kind).eq("id", id).maybeSingle();
  if (error) throw error;
  return !!data;
}

function linkDescription(link: StoredLink, target?: LinkTarget): ProjectLink {
  if (!target) return { id: link.id, kind: link.kind, label: "Élément indisponible" };
  const href = {
    client: `${ROUTES.CLIENTS}/${target.id}`,
    supplier: ROUTES.CONTACTS,
    invoice: ROUTES.FACTURE_DETAIL(target.id),
    quote: ROUTES.FACTURE_DETAIL(target.id),
    purchase_order: `${ROUTES.INBOX}?document_id=${target.id}`,
  }[link.kind];
  const status = (link.kind === "quote" ? target.devis_status : INVOICE_STATUS_LABELS[target.status ?? ""]) || "";
  const detail = target.subtotal == null ? undefined : [
    status,
    `${formatCurrency(Number(target.subtotal) - Number(target.discount_amount ?? 0), target.currency)} HT`,
  ].filter(Boolean).join(" · ");
  return { id: link.id, kind: link.kind, label: targetName(link.kind, target), href, detail, generated: Boolean(target.project_billing_project_id) };
}

export async function loadProjectDetails(access: ProjectAccess, project: Project) {
  const projectId = project.id;
  const [entries, storedLinks] = await Promise.all([
    readPages<ProjectEntry>((from, to) => access.db.from("workspace_project_entries")
      .select("id,kind,title,entry_date,hours,cost,billable_value,completed,approved_for_billing,assignee_id,estimated_hours,is_blocked").eq("project_id", projectId)
      .order("created_at", { ascending: false }).order("id").range(from, to).returns<ProjectEntry[]>()),
    readPages<StoredLink>((from, to) => access.db.from("workspace_project_links")
      .select("id,kind,target_id").eq("project_id", projectId).order("id")
      .range(from, to).returns<StoredLink[]>()),
  ]);

  const groups = await Promise.all((Object.keys(PROJECT_LINK_LABELS) as ProjectLinkKind[]).map(async kind => {
    const links = storedLinks.filter(link => link.kind === kind);
    if (!canReadProjectLink(access, kind)) return { links: [], invoices: [], customers: [] };
    const targets = new Map<string, LinkTarget>();
    const invoices: ProjectInvoice[] = [];
    for (let offset = 0; offset < links.length; offset += PAGE_SIZE) {
      const ids = links.slice(offset, offset + PAGE_SIZE).map(link => link.target_id);
      const result = await projectLinkTargets(access, kind).in("id", ids).returns<LinkTarget[]>();
      if (result.error) throw result.error;
      for (const target of result.data) targets.set(target.id, target);
      if (kind !== "invoice" || !result.data.length) continue;
      const sales = result.data as ProjectInvoice[];
      invoices.push(...sales);
      const issued = new Map(sales.filter(invoice => isInvoiceBookableStatus(invoice.status)).map(invoice => [invoice.id, invoice]));
      if (!issued.size) continue;
      const credits = await readPages<ProjectInvoice>((from, to) => salesDocuments(access)
        .eq("invoice_type", "avoir_client").in("linked_invoice_id", [...issued.keys()])
        .order("id").range(from, to).returns<ProjectInvoice[]>());
      for (const credit of credits) {
        const original = credit.linked_invoice_id && issued.get(credit.linked_invoice_id);
        if (original && original.client_id === credit.client_id && original.currency === credit.currency) invoices.push(credit);
      }
    }
    return {
      links: links.map(link => linkDescription(link, targets.get(link.target_id))),
      invoices,
      customers: kind === "client" ? [...targets.values()].map(target => ({ value: target.id, label: targetName(kind, target) })) : [],
    };
  }));
  const invoices = groups.flatMap(group => group.invoices);
  const generatedIds = invoices.filter(invoice => invoice.project_billing_project_id === projectId).map(invoice => invoice.id);
  const allocations: ProjectAllocation[] = [];
  for (let offset = 0; offset < generatedIds.length; offset += PAGE_SIZE) {
    const ids = generatedIds.slice(offset, offset + PAGE_SIZE);
    allocations.push(...await readPages<ProjectAllocation>((from, to) => access.db.from("workspace_project_invoice_lines")
      .select("invoice_id,entry_id,amount").in("invoice_id", ids)
      .order("invoice_id").order("entry_id").range(from, to).returns<ProjectAllocation[]>()));
  }
  return {
    entries,
    links: groups.flatMap(group => group.links),
    customers: groups.flatMap(group => group.customers),
    finances: projectFinances(entries, invoices, project.billing_mode),
    billing: projectBilling(project.billing_mode, entries, invoices, allocations),
  };
}
