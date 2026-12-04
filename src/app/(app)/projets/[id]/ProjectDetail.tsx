"use client";

// Adapted from the Astryx work-item-detail template.
import { useState, type ReactNode } from "react";
import NextLink from "next/link";
import { FolderKanban, Pencil, Plus, UserPlus, X } from "lucide-react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { Section } from "@astryxdesign/core/Section";
import { Table, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import PageHeader from "@/components/PageHeader";
import {
  PROJECT_BILLING_MODES, PROJECT_ENTRY_LABELS, PROJECT_LINK_LABELS, PROJECT_STATUSES, projectForecast, type Project, type ProjectEntry, type ProjectEntryKind, type ProjectLink,
  type ProjectLinkKind, type ProjectOption, type projectFinances,
} from "@/lib/projects";
import { ROUTES } from "@/lib/routes";
import { formatCurrency, formatDate } from "@/lib/utils";
import { approveProjectEntry, completeProjectCheckpoint, deleteProjectInvoiceDraft, removeProjectRecord } from "../actions";
import ProjectFormDrawer from "../ProjectFormDrawer";
import { BillingTable, ProjectBillingDrawer, type Billing } from "../ProjectBilling";
import { AssignProjectDrawer, ProjectEntryDrawer, ProjectLinkDrawer } from "../ProjectRecordDrawers";

type Drawer =
  | { type: "edit" | "assign" | "billing" }
  | { type: "entry"; kind: ProjectEntryKind; entry?: ProjectEntry }
  | { type: "link"; kinds: ProjectLinkKind[] };

const number = new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 2 });
const percentage = new Intl.NumberFormat("fr-MA", { style: "percent", maximumFractionDigits: 1 });

function date(value: string | null) {
  return value ? formatDate(value) : "—";
}

function ProjectSection({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Section paddingInline={0} paddingBlock={4} dividers={["top"]}>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Heading level={4} accessibilityLevel={2}>{title}</Heading>
          {action}
        </HStack>
        {children}
      </VStack>
    </Section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <VStack gap={1}>
      <dt><Text size="sm">{label}</Text></dt>
      <dd><Text weight="semibold">{value}</Text></dd>
    </VStack>
  );
}

export default function ProjectDetail({ project, entries, links, finances, billing, customers, assignees, canUpdate, canCreate, canDeleteInvoice, canReadPurchases }: {
  project: Project;
  entries: ProjectEntry[];
  links: ProjectLink[];
  finances: ReturnType<typeof projectFinances>;
  billing: Billing;
  customers: ProjectOption[];
  canCreate: boolean;
  canDeleteInvoice: boolean;
  assignees: ProjectOption[];
  canUpdate: boolean;
  canReadPurchases: boolean;
}) {
  const [drawer, setDrawer] = useState<Drawer>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const tasks = entries.filter(entry => entry.kind === "task");
  const forecast = projectForecast(project.estimate, project.remaining_cost_estimate, finances.cost);
  const milestones = entries.filter(entry => entry.kind === "milestone");
  const workLogs = entries.filter(entry => entry.kind === "time" || entry.kind === "expense");
  const contacts = links.filter(link => link.kind === "client" || link.kind === "supplier");
  const documents = links.filter(link => link.kind !== "client" && link.kind !== "supplier");
  const assignee = project.assignee_id
    ? assignees.find(member => member.value === project.assignee_id)?.label ?? "Membre indisponible"
    : "Non affecté";

  async function changeRecord(action: () => Promise<{ error?: string; id?: string }>) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await action();
      setError(result.error);
    } catch {
      setError("Impossible d’enregistrer la modification. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  function remove(id: string, label: string, section: "entries" | "links") {
    if (window.confirm(section === "links" ? `Dissocier « ${label} » du projet ?` : `Supprimer « ${label} » du projet ?`)) {
      void changeRecord(() => removeProjectRecord(project.id, id, section));
    }
  }

  function openEntry(kind: ProjectEntryKind, entry?: ProjectEntry) {
    setDrawer({ type: "entry", kind, entry });
  }

  const taskState: TableColumn<ProjectEntry> = {
    key: "completed", header: "Terminé",
    renderCell: row => canUpdate ? (
      <CheckboxInput label={`Marquer comme terminé · ${row.title}`} isLabelHidden value={row.completed}
        isDisabled={busy} changeAction={checked => changeRecord(() => completeProjectCheckpoint(project.id, row.id, checked))} />
    ) : row.completed ? "Oui" : "Non",
  };
  const entryActions: TableColumn<ProjectEntry> = {
    key: "actions", header: "Actions", align: "end",
    renderCell: row => (
      <HStack hAlign="end" gap={1}>
        <IconButton label={`Modifier ${row.title}`} tooltip="Modifier" icon={<Icon icon={Pencil} />}
          size="sm" variant="ghost" isDisabled={busy} onClick={() => openEntry(row.kind, row)} />
        <IconButton label={`Supprimer ${row.title}`} tooltip="Supprimer" icon={<Icon icon={X} />}
          size="sm" variant="ghost" isDisabled={busy} onClick={() => remove(row.id, row.title, "entries")} />
      </HStack>
    ),
  };
  const entryTitle: TableColumn<ProjectEntry> = { key: "title", header: "Libellé", width: proportional(2) };
  const amounts: TableColumn<ProjectEntry>[] = [
    { key: "cost", header: "Coût HT", align: "end", renderCell: row => <Text textWrap="nowrap">{formatCurrency(row.cost)}</Text> },
    { key: "billable_value", header: "Valeur HT", align: "end", renderCell: row => <Text textWrap="nowrap">{formatCurrency(row.billable_value)}</Text> },
  ];
  const taskColumns = [
    taskState, { ...entryTitle, header: "Tâche", renderCell: (row: ProjectEntry) => (
      <VStack gap={1}>
        <Text weight="semibold">{row.title}</Text>
        {row.is_blocked && <Text size="sm">Bloqué</Text>}
        {row.assignee_id && <Text size="sm">{assignees.find(member => member.value === row.assignee_id)?.label ?? "Membre indisponible"}</Text>}
        {row.estimated_hours !== null && <Text size="sm">{number.format(row.estimated_hours)} h estimées</Text>}
      </VStack>
    ) },
    { key: "entry_date", header: "Échéance", renderCell: (row: ProjectEntry) => date(row.entry_date) },
    ...amounts, ...(canUpdate ? [entryActions] : []),
  ];
  const logColumns = [
    entryTitle,
    { key: "kind", header: "Type", renderCell: (row: ProjectEntry) => PROJECT_ENTRY_LABELS[row.kind] },
    { key: "entry_date", header: "Date", renderCell: (row: ProjectEntry) => date(row.entry_date) },
    { key: "hours", header: "Heures", renderCell: (row: ProjectEntry) => row.hours == null ? "—" : number.format(row.hours) },
    ...amounts, ...(canUpdate ? [entryActions] : []),
  ];
  const linkColumns: TableColumn<ProjectLink>[] = [
    { key: "label", header: "Nom ou référence", width: proportional(2), renderCell: link => link.href
      ? <Link as={NextLink} href={link.href} weight="semibold" color="inherit">{link.label}</Link>
      : link.label },
    { key: "kind", header: "Type", width: proportional(1), renderCell: link => PROJECT_LINK_LABELS[link.kind] },
    ...(canUpdate ? [{
      key: "actions", header: "Actions", align: "end" as const, renderCell: (link: ProjectLink) => link.generated ? null : (
        <IconButton label={`Dissocier ${link.label}`} tooltip="Dissocier" icon={<Icon icon={X} />} size="sm"
          variant="ghost" isDisabled={busy} onClick={() => remove(link.id, link.label, "links")} />
      ),
    }] : []),
  ];
  const documentColumns = [
    ...linkColumns.slice(0, 2),
    { key: "detail", header: "Statut et montant", width: proportional(2), renderCell: (link: ProjectLink) => link.detail ?? "—" },
    ...linkColumns.slice(2),
  ];

  return (
    <section aria-label={project.name}>
      <VStack gap={3}>
        <Link as={NextLink} href={ROUTES.PROJECTS}>Tous les projets</Link>
        <PageHeader title={project.name} icon={<Icon icon={FolderKanban} />}
          action={canUpdate && <Button label="Modifier le projet" variant="primary" icon={<Icon icon={Pencil} />}
            onClick={() => setDrawer({ type: "edit" })} />} />
        {error && <Banner status="error" title={error} />}
        <section className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-4" aria-label="Fiche du projet">
          <VStack gap={4} className="min-w-0 xl:col-start-4 xl:row-start-1">
            <ProjectSection title="Détails du projet" action={canUpdate && (
              <Button label="Affecter" variant="secondary" size="sm" icon={<Icon icon={UserPlus} />}
                onClick={() => setDrawer({ type: "assign" })} />
            )}>
              <dl className="grid grid-cols-2 gap-4 xl:grid-cols-1">
                <Fact label="Statut" value={PROJECT_STATUSES[project.status]} />
                <Fact label="Responsable" value={assignee} />
                <Fact label="Échéance" value={date(project.deadline)} />
                <Fact label="Mode de facturation" value={PROJECT_BILLING_MODES[project.billing_mode]} />
                <Fact label="Estimation HT" value={project.estimate == null ? "—" : formatCurrency(project.estimate)} />
              </dl>
              {project.description && <Text as="p" className="whitespace-pre-wrap break-words">{project.description}</Text>}
            </ProjectSection>
          </VStack>
          <VStack gap={4} className="min-w-0 xl:col-span-3 xl:col-start-1 xl:row-start-1">
            <ProjectSection title="Facturation et rentabilité">
              <dl className="grid grid-cols-2 gap-4 lg:grid-cols-3">
                <Fact label={billing.manualInvoices ? "Solde global HT" : "Validé à facturer HT"}
                  value={formatCurrency(billing.manualInvoices ? finances.toInvoice : billing.available)} />
                <Fact label="Valeur facturable HT" value={formatCurrency(finances.billable)} />
                <Fact label="Facturé net HT" value={formatCurrency(finances.invoiced)} />
                <Fact label="Factures en brouillon HT" value={formatCurrency(finances.draft)} />
                <Fact label="Coûts HT" value={formatCurrency(finances.cost)} />
                <Fact label="Résultat HT" value={formatCurrency(finances.profit)} />
                <Fact label="Marge bénéficiaire" value={finances.margin == null ? "—" : percentage.format(finances.margin)} />
              </dl>

              {forecast && (
                <VStack gap={2}>
                  <dl className="grid grid-cols-2 gap-4 lg:grid-cols-3">
                    <Fact label="Coût prévu à terminaison" value={formatCurrency(forecast.cost)} />
                    <Fact label="Résultat prévisionnel" value={formatCurrency(forecast.profit)} />
                    <Fact label="Marge prévisionnelle" value={forecast.margin === null ? "—" : percentage.format(forecast.margin)} />
                  </dl>
                  <Text as="p" size="sm">La prévision compare les revenus prévus aux coûts saisis et aux coûts restant à engager.</Text>
                </VStack>
              )}
              {finances.foreignCurrency && <Banner status="warning" title="Le calcul tient compte uniquement des factures et avoirs en MAD." />}
              <dl className="grid grid-cols-2 gap-4 lg:grid-cols-3">
                <Fact label={`Valeur du temps · ${number.format(finances.hours)} h`} value={formatCurrency(finances.timeValue)} />
                <Fact label="Valeur des tâches" value={formatCurrency(finances.taskValue)} />
                <Fact label="Valeur des dépenses" value={formatCurrency(finances.expenseValue)} />
                {milestones.length > 0 && <Fact label="Valeur des jalons" value={formatCurrency(finances.milestoneValue)} />}
              </dl>
            </ProjectSection>
            <ProjectSection title="À facturer" action={canCreate && billing.available > 0 && customers.length > 0 && (
              <Button label="Créer un brouillon de facture" variant="primary" size="sm" onClick={() => setDrawer({ type: "billing" })} />
            )}>
              {billing.available > 0 && customers.length === 0 && <Text as="p" size="sm">Liez un client au projet pour créer un brouillon.</Text>}
              <BillingTable billing={billing} canApprove={canUpdate} canDeleteInvoice={canDeleteInvoice} busy={busy}
                onDeleteDraft={id => void changeRecord(() => deleteProjectInvoiceDraft(project.id, id))}
                onApprove={(id, approved) => changeRecord(() => approveProjectEntry(project.id, id, approved))} />
            </ProjectSection>
            <ProjectSection title="Jalons" action={canUpdate && (
              <Button label="Ajouter un jalon" variant="secondary" size="sm" icon={<Icon icon={Plus} />} onClick={() => openEntry("milestone")} />
            )}>
              {milestones.length ? (
                <Table data={milestones} columns={[taskState, { ...taskColumns[1], header: "Jalon" }, ...taskColumns.slice(2)]}
                  idKey="id" density="compact" dividers="rows" />
              ) : <Text as="p">Aucun jalon pour ce projet.</Text>}
            </ProjectSection>
            <ProjectSection title="Tâches du projet" action={canUpdate && (
              <Button label="Ajouter une tâche" variant="secondary" size="sm" icon={<Icon icon={Plus} />} onClick={() => openEntry("task")} />
            )}>
              {tasks.length ? (
                <Table data={tasks} columns={taskColumns} idKey="id" density="compact" dividers="rows" />
              ) : <Text as="p">Aucune tâche pour ce projet.</Text>}
            </ProjectSection>
            <ProjectSection title="Temps et dépenses" action={canUpdate && (
              <HStack gap={2} wrap="wrap">
                <Button label="Consigner du temps" variant="secondary" size="sm" onClick={() => openEntry("time")} />
                <Button label="Ajouter une dépense" variant="secondary" size="sm" onClick={() => openEntry("expense")} />
              </HStack>
            )}>
              {workLogs.length ? (
                <Table data={workLogs} columns={logColumns} idKey="id" density="compact" dividers="rows" />
              ) : <Text as="p">Aucun temps ni dépense enregistré.</Text>}
            </ProjectSection>
            <ProjectSection title="Contacts" action={canUpdate && (
              <Button label="Lier un contact" variant="secondary" size="sm"
                onClick={() => setDrawer({ type: "link", kinds: canReadPurchases ? ["client", "supplier"] : ["client"] })} />
            )}>
              {contacts.length ? (
                <Table data={contacts} columns={linkColumns} idKey="id" density="compact" dividers="rows" />
              ) : <Text as="p">Aucun contact lié.</Text>}
            </ProjectSection>
            <ProjectSection title="Factures, devis et bons de commande" action={canUpdate && (
              <Button label="Lier un document" variant="secondary" size="sm"
                onClick={() => setDrawer({ type: "link", kinds: canReadPurchases ? ["invoice", "quote", "purchase_order"] : ["invoice", "quote"] })} />
            )}>
              {documents.length ? (
                <Table data={documents} columns={documentColumns} idKey="id" density="compact" dividers="rows" />
              ) : <Text as="p">Aucun document lié.</Text>}
            </ProjectSection>
          </VStack>
        </section>
      </VStack>
      {drawer?.type === "billing" && <ProjectBillingDrawer projectId={project.id} rows={billing.rows} customers={customers} onClose={() => setDrawer(undefined)} />}
      {drawer?.type === "edit" && <ProjectFormDrawer project={project} onClose={() => setDrawer(undefined)} />}
      {drawer?.type === "assign" && <AssignProjectDrawer project={project} assignees={assignees} onClose={() => setDrawer(undefined)} />}
      {drawer?.type === "entry" && <ProjectEntryDrawer projectId={project.id} kind={drawer.kind} entry={drawer.entry} assignees={assignees} onClose={() => setDrawer(undefined)} />}
      {drawer?.type === "link" && <ProjectLinkDrawer projectId={project.id} kinds={drawer.kinds} onClose={() => setDrawer(undefined)} />}
    </section>
  );
}
