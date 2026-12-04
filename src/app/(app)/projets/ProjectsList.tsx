"use client";

// Adapted from the Astryx table-grouped template.
import { useState } from "react";
import NextLink from "next/link";
import { FolderKanban, Plus, Search } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { Table, proportional, type TableColumn } from "@astryxdesign/core/Table";
import { TextInput } from "@astryxdesign/core/TextInput";
import PageHeader from "@/components/PageHeader";
import { PROJECT_STATUSES, type Project, type ProjectOption } from "@/lib/projects";
import { ROUTES } from "@/lib/routes";
import { formatCurrency, formatDate } from "@/lib/utils";
import { WORKSPACE_LABELS } from "@/lib/workspace-labels";
import ProjectFormDrawer from "./ProjectFormDrawer";

const filters = [
  { value: "all", label: "Tous les projets" },
  { value: "draft", label: "Brouillons" },
  { value: "in_progress", label: "En cours" },
  { value: "closed", label: "Clôturés" },
];

export default function ProjectsList({ projects, assignees, canCreate }: {
  projects: Project[];
  assignees: ProjectOption[];
  canCreate: boolean;
}) {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const assigneeNames = new Map(assignees.map(member => [member.value, member.label]));
  const term = search.trim().toLocaleLowerCase("fr-MA");
  const rows = projects
    .map(project => ({
      ...project,
      assignee: project.assignee_id ? assigneeNames.get(project.assignee_id) || "Membre indisponible" : "Non affecté",
    }))
    .filter(project => (filter === "all" || filter === project.status)
      && [project.name, project.assignee].some(value => value.toLocaleLowerCase("fr-MA").includes(term)));

  const columns: TableColumn<(typeof rows)[number]>[] = [
    { key: "name", header: "Projet", width: proportional(2), renderCell: row => (
      <Link as={NextLink} href={ROUTES.PROJECT(row.id)} weight="semibold" color="inherit">{row.name}</Link>
    ) },
    { key: "status", header: "Statut", width: proportional(1), renderCell: row => PROJECT_STATUSES[row.status] },
    { key: "assignee", header: "Responsable", width: proportional(1) },
    { key: "deadline", header: "Échéance", width: proportional(1), renderCell: row => row.deadline ? formatDate(row.deadline) : "—" },
    { key: "estimate", header: "Estimation HT", width: proportional(1), align: "end",
      renderCell: row => row.estimate === null ? "—" : formatCurrency(row.estimate) },
  ];

  return (
    <section aria-label={WORKSPACE_LABELS.PROJECTS}>
      <PageHeader title={WORKSPACE_LABELS.PROJECTS} icon={<Icon icon={FolderKanban} aria-hidden="true" />}
        action={canCreate && <Button variant="primary" label="Nouveau projet" icon={<Icon icon={Plus} />}
          onClick={() => setCreating(true)} />} />
      <VStack gap={4}>
        <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
          <HStack gap={1} wrap="wrap" role="group" aria-label="Statut des projets">
            {filters.map(option => (
              <Button key={option.value} label={option.label} size="sm"
                variant={filter === option.value ? "secondary" : "ghost"}
                aria-pressed={filter === option.value} onClick={() => setFilter(option.value)} />
            ))}
          </HStack>
          <TextInput label="Rechercher un projet" isLabelHidden type="search" size="sm" startIcon={Search}
            placeholder="Rechercher un projet" value={search} onChange={setSearch} />
        </HStack>
        {rows.length > 0 ? (
          <Table data={rows} columns={columns} idKey="id" density="compact" dividers="rows" hasHover />
        ) : (
          <EmptyState headingLevel={2} title={projects.length ? "Aucun projet ne correspond à ces filtres." : "Aucun projet pour le moment."}
            actions={(term || filter !== "all") && <Button label="Tout afficher" variant="secondary"
              onClick={() => { setSearch(""); setFilter("all"); }} />} />
        )}
      </VStack>
      {creating && canCreate && <ProjectFormDrawer assignees={assignees} onClose={() => setCreating(false)} />}
    </section>
  );
}
