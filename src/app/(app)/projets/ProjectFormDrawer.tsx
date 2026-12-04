"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { PROJECT_BILLING_MODES, PROJECT_STATUSES, type Project, type ProjectOption } from "@/lib/projects";
import { ROUTES } from "@/lib/routes";
import { saveProject } from "./actions";

export const statusOptions = Object.entries(PROJECT_STATUSES).map(([value, label]) => ({ value, label }));

export function readAmount(value: string) {
  const normalized = value.trim().replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(normalized) ? Number(normalized) : NaN;
}

export function ProjectDrawer({ title, onClose, onSave, saveLabel = "Enregistrer", children }: {
  title: string;
  onClose: () => void;
  onSave: () => Promise<{ error?: string; id?: string }>;
  saveLabel?: string;
  children: (saving: boolean) => ReactNode;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  return (
    <WorkspaceFormDrawer open title={title} saving={saving} onClose={onClose}>
      <form onSubmit={async event => {
        event.preventDefault();
        if (saving) return;
        setError(undefined);
        setSaving(true);
        try {
          const result = await onSave();
          if (result.error || !result.id) setError(result.error || "Impossible d’enregistrer la modification.");
          else onClose();
        } catch {
          setError("Impossible d’enregistrer la modification. Réessayez.");
        } finally {
          setSaving(false);
        }
      }}>
        <VStack gap={4} padding={4}>
          {children(saving)}
          {error && <Banner status="error" title={error} />}
          <HStack gap={2} hAlign="end" wrap="wrap">
            <Button label="Annuler" variant="secondary" type="button" onClick={onClose} isDisabled={saving} />
            <Button label={saveLabel} variant="primary" type="submit" isLoading={saving} />
          </HStack>
        </VStack>
      </form>
    </WorkspaceFormDrawer>
  );
}

export function AssigneeField({ value, onChange, assignees, saving }: {
  value: string;
  onChange: (value: string) => void;
  assignees: ProjectOption[];
  saving: boolean;
}) {
  const missingAssignee = value && !assignees.some(member => member.value === value);
  return (
    <Selector label="Affecter à" value={value} onChange={onChange} width="100%" isDisabled={saving}
      options={[
        { value: "", label: "Non affecté" },
        ...(missingAssignee ? [{ value, label: "Membre indisponible", disabled: true }] : []),
        ...assignees,
      ]} placeholder="Non affecté" />
  );
}

export default function ProjectFormDrawer({ project, assignees = [], onClose }: {
  project?: Project;
  assignees?: ProjectOption[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(project?.name ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [billingMode, setBillingMode] = useState<string>(project?.billing_mode ?? "time_and_materials");
  const [status, setStatus] = useState<string>(project?.status ?? "draft");
  const [assignee, setAssignee] = useState("");
  const [deadline, setDeadline] = useState(project?.deadline ?? undefined);
  const [remainingCost, setRemainingCost] = useState(String(project?.remaining_cost_estimate ?? ""));
  const [estimate, setEstimate] = useState(String(project?.estimate ?? ""));

  async function save() {
    const result = await saveProject({
      id: project?.id, name, description, status, billing_mode: billingMode, deadline: deadline || null,
      estimate: estimate.trim() ? readAmount(estimate) : null,
      remaining_cost_estimate: remainingCost.trim() ? readAmount(remainingCost) : null,
      assignee_id: assignee || null,
    });
    if ("id" in result && !project) router.push(ROUTES.PROJECT(result.id));
    return result;
  }

  return (
    <ProjectDrawer title={project ? "Modifier le projet" : "Nouveau projet"}
      onClose={onClose} onSave={save} saveLabel={project ? "Enregistrer" : "Créer le projet"}>
      {saving => <>
        <TextInput label="Nom du projet" value={name} onChange={setName} width="100%" isRequired isDisabled={saving} />
        <TextArea label="Description" value={description} onChange={setDescription} maxLength={4000} isDisabled={saving} />
        <Selector label="Statut" value={status} onChange={setStatus} options={statusOptions} width="100%" isDisabled={saving} />
        <Selector label="Mode de facturation" value={billingMode} onChange={setBillingMode}
          options={Object.entries(PROJECT_BILLING_MODES).map(([value, label]) => ({ value, label }))}
          width="100%" isDisabled={saving} />
        {!project && <AssigneeField value={assignee} onChange={setAssignee} assignees={assignees} saving={saving} />}
        <DateInput label="Échéance" value={deadline as ComponentProps<typeof DateInput>["value"]} onChange={setDeadline} placeholder="JJ/MM/AAAA"
          weekStartsOn="mon" hasClear width="100%" isDisabled={saving} />
        <TextInput label="Revenus prévus (MAD HT)" value={estimate} onChange={setEstimate}
          inputMode="decimal" width="100%" isDisabled={saving} />
        <TextInput label="Coûts restant à engager (MAD HT)" value={remainingCost} onChange={setRemainingCost}
          inputMode="decimal" width="100%" isDisabled={saving} />
      </>}
    </ProjectDrawer>
  );
}
