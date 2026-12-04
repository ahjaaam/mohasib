"use client";

import { useState, type ComponentProps } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { DateInput } from "@astryxdesign/core/DateInput";
import { HStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { businessDate } from "@/lib/finance/period";
import {
  isProjectCheckpoint, PROJECT_ENTRY_LABELS, PROJECT_LINK_LABELS, type Project, type ProjectEntry, type ProjectEntryKind, type ProjectLinkKind, type ProjectOption,
} from "@/lib/projects";
import { assignProject, linkProjectRecord, saveProjectEntry, searchProjectLinks } from "./actions";
import { AssigneeField, ProjectDrawer, readAmount } from "./ProjectFormDrawer";

export function AssignProjectDrawer({ project, assignees, onClose }: {
  project: Project;
  assignees: ProjectOption[];
  onClose: () => void;
}) {
  const [assignee, setAssignee] = useState(project.assignee_id ?? "");
  return (
    <ProjectDrawer title="Affecter le projet" onClose={onClose}
      onSave={() => assignProject(project.id, assignee || null)}>
      {saving => <AssigneeField value={assignee} onChange={setAssignee} assignees={assignees} saving={saving} />}
    </ProjectDrawer>
  );
}

export function ProjectEntryDrawer({ projectId, kind, entry, assignees, onClose }: {
  projectId: string;
  kind: ProjectEntryKind;
  entry?: ProjectEntry;
  assignees: ProjectOption[];
  onClose: () => void;
}) {
  const [title, setTitle] = useState(entry?.title ?? "");
  const [date, setDate] = useState(entry?.entry_date ?? (isProjectCheckpoint(kind) ? undefined : businessDate()));
  const [hours, setHours] = useState(String(entry?.hours ?? ""));
  const [cost, setCost] = useState(String(entry?.cost ?? ""));
  const [value, setValue] = useState(String(entry?.billable_value ?? ""));
  const [assignee, setAssignee] = useState(entry?.assignee_id ?? "");
  const [estimatedHours, setEstimatedHours] = useState(String(entry?.estimated_hours ?? ""));
  const [blocked, setBlocked] = useState(entry?.is_blocked ?? false);
  const isCheckpoint = isProjectCheckpoint(kind);
  const isTime = kind === "time";
  const titles = { task: "Ajouter une tâche", time: "Consigner du temps", expense: "Ajouter une dépense", milestone: "Ajouter un jalon" };

  return (
    <ProjectDrawer title={entry ? `Modifier · ${PROJECT_ENTRY_LABELS[kind]}` : titles[kind]} onClose={onClose}
      onSave={() => saveProjectEntry(projectId, {
        id: entry?.id, kind, title, entry_date: date || null,
        hours: isTime ? readAmount(hours) : null,
        cost: cost.trim() ? readAmount(cost) : 0,
        billable_value: value.trim() ? readAmount(value) : 0,
        completed: entry?.completed ?? false,
        assignee_id: assignee || null,
        estimated_hours: estimatedHours.trim() ? readAmount(estimatedHours) : null,
        is_blocked: blocked,
      })}>
      {saving => <>
        <TextInput label={isCheckpoint ? `Nom · ${PROJECT_ENTRY_LABELS[kind]}` : "Libellé"} value={title} onChange={setTitle}
          isRequired isDisabled={saving} width="100%" />
        <DateInput label={isCheckpoint ? "Échéance" : "Date"} value={date as ComponentProps<typeof DateInput>["value"]} onChange={setDate}
          placeholder="JJ/MM/AAAA" weekStartsOn="mon" isRequired={!isCheckpoint} hasClear={isCheckpoint} isDisabled={saving} width="100%" />
        {isCheckpoint && <>
          <AssigneeField value={assignee} onChange={setAssignee} assignees={assignees} saving={saving} />
          <TextInput label="Charge estimée (heures)" value={estimatedHours} onChange={setEstimatedHours}
            inputMode="decimal" isDisabled={saving} width="100%" />
          {!entry?.completed && <CheckboxInput label="Signaler un blocage" value={blocked} onChange={setBlocked} isDisabled={saving} />}
        </>}
        {isTime && <TextInput label="Durée (heures)" value={hours} onChange={setHours} inputMode="decimal"
          isRequired isDisabled={saving} width="100%" />}
        <TextInput label="Coût total (MAD HT)" value={cost} onChange={setCost} inputMode="decimal"
          isDisabled={saving} placeholder="0" width="100%" />
        <TextInput label="Valeur facturable (MAD HT)" value={value} onChange={setValue} inputMode="decimal"
          isDisabled={saving} placeholder="0" width="100%" />
      </>}
    </ProjectDrawer>
  );
}

export function ProjectLinkDrawer({ projectId, kinds, onClose }: {
  projectId: string;
  kinds: ProjectLinkKind[];
  onClose: () => void;
}) {
  const [kind, setKind] = useState(kinds[0]);
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState("");
  const [result, setResult] = useState<{ options: ProjectOption[]; error?: string }>();
  const [loading, setLoading] = useState(false);

  async function find() {
    setLoading(true);
    setTarget("");
    try {
      setResult(await searchProjectLinks(projectId, kind, search));
    } catch {
      setResult({ options: [], error: "Impossible de charger les résultats. Réessayez." });
    } finally {
      setLoading(false);
    }
  }

  return (
    <ProjectDrawer title={kinds[0] === "client" ? "Lier un contact" : "Lier un document"} onClose={onClose}
      saveLabel="Lier" onSave={() => linkProjectRecord(projectId, kind, target)}>
      {saving => <>
        <Selector label="Type" value={kind} options={kinds.map(value => ({ value, label: PROJECT_LINK_LABELS[value] }))}
          width="100%" isDisabled={saving || loading}
          onChange={value => {
            setKind(value as ProjectLinkKind);
            setSearch("");
            setTarget("");
            setResult(undefined);
          }} />
        <HStack gap={2} vAlign="end" wrap="wrap">
          <TextInput label="Nom ou référence" type="search" value={search} onChange={value => {
            setSearch(value);
            setTarget("");
            setResult(undefined);
          }} isDisabled={saving || loading} />
          <Button label="Rechercher" variant="secondary" type="button" onClick={() => void find()}
            isLoading={loading} isDisabled={saving} />
        </HStack>
        {result?.error && <Banner status="error" title={result.error} />}
        {result && !result.error && <Selector label="Résultats" value={target} onChange={setTarget}
          options={result.options} placeholder="Sélectionnez un résultat" emptyText="Aucun résultat"
          width="100%" isDisabled={saving || loading} />}
      </>}
    </ProjectDrawer>
  );
}
