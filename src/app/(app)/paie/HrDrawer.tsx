"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { cancelAbsence, recordAbsence, saveEmployee } from "./actions";
import { absenceKinds, employeeName, hrHref, hrInputDate, type Absence, type Employee } from "@/lib/workspace-hr";

export type HrDrawerMode =
  | { kind: "employee"; employee?: Employee }
  | { kind: "absence" }
  | { kind: "cancel"; absence: Absence };

export default function HrDrawer({ mode, employees, defaultDate, onClose }: {
  mode: HrDrawerMode;
  employees: Employee[];
  defaultDate: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const employee = mode.kind === "employee" ? mode.employee : undefined;
  const [employeeFields, setEmployeeFields] = useState({
    first_name: employee?.first_name ?? "",
    last_name: employee?.last_name ?? "",
    position: employee?.position ?? "",
    department: employee?.department ?? "",
    hired_on: employee?.hired_on ?? defaultDate,
    ended_on: employee?.ended_on ?? "",
  });
  const [absence, setAbsence] = useState({
    employee_id: employees[0]?.id ?? "",
    kind: "leave",
    starts_on: defaultDate,
    ends_on: defaultDate,
  });
  const [requestId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function updateEmployee(key: keyof typeof employeeFields, value: string) {
    setEmployeeFields(fields => ({ ...fields, [key]: value }));
  }

  function updateAbsence(key: keyof typeof absence, value: string) {
    setAbsence(fields => ({
      ...fields,
      [key]: value,
      ...(key === "starts_on" && value > fields.ends_on ? { ends_on: value } : {}),
    }));
  }

  async function submit() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const result = mode.kind === "employee"
        ? await saveEmployee({ ...employeeFields, ended_on: employeeFields.ended_on || null, id: employee?.id ?? requestId, revision: employee?.revision ?? null })
        : mode.kind === "absence"
          ? await recordAbsence({ ...absence, id: requestId })
          : await cancelAbsence(mode.absence.id);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (mode.kind === "absence") router.replace(hrHref("absences", { month: absence.starts_on.slice(0, 7) }));
      router.refresh();
      onClose();
    } catch {
      setError("Impossible d’enregistrer la modification. Réessayez.");
    } finally {
      setSaving(false);
    }
  }

  const title = mode.kind === "employee"
    ? employee ? "Modifier la fiche salarié" : "Ajouter un salarié"
    : mode.kind === "absence" ? "Enregistrer une absence" : "Annuler cette absence";

  return (
    <WorkspaceFormDrawer open saving={saving} title={title} onClose={onClose}>
      <VStack gap={4}>
        {error && <Banner status="error" title={error} />}
        {mode.kind === "employee" && (
          <VStack gap={3}>
            <TextInput isRequired isDisabled={saving} label="Prénom" value={employeeFields.first_name} onChange={value => updateEmployee("first_name", value)} />
            <TextInput isRequired isDisabled={saving} label="Nom" value={employeeFields.last_name} onChange={value => updateEmployee("last_name", value)} />
            <TextInput isRequired isDisabled={saving} label="Poste" value={employeeFields.position} onChange={value => updateEmployee("position", value)} />
            <TextInput isDisabled={saving} label="Service" value={employeeFields.department} onChange={value => updateEmployee("department", value)} />
            <DateInput isRequired isDisabled={saving} label="Date d’embauche" format="system_date" placeholder="Sélectionner une date"
              value={hrInputDate(employeeFields.hired_on)} onChange={value => updateEmployee("hired_on", value ?? "")} />
            {employee && <DateInput hasClear isDisabled={saving} label="Dernier jour d’emploi" format="system_date" placeholder="Sélectionner une date"
              min={hrInputDate(employeeFields.hired_on)} value={hrInputDate(employeeFields.ended_on)} onChange={value => updateEmployee("ended_on", value ?? "")} />}
          </VStack>
        )}
        {mode.kind === "absence" && (
          <VStack gap={3}>
            <Selector label="Salarié" value={absence.employee_id} isDisabled={saving}
              options={employees.map(person => ({ value: person.id, label: employeeName(person) }))}
              onChange={value => updateAbsence("employee_id", value)} />
            <Selector label="Type d’absence" value={absence.kind} isDisabled={saving}
              options={Object.entries(absenceKinds).map(([value, label]) => ({ value, label }))}
              onChange={value => updateAbsence("kind", value)} />
            <DateInput isRequired isDisabled={saving} label="Premier jour" format="system_date" placeholder="Sélectionner une date"
              value={hrInputDate(absence.starts_on)} onChange={value => updateAbsence("starts_on", value ?? "")} />
            <DateInput isRequired isDisabled={saving} label="Dernier jour" format="system_date" placeholder="Sélectionner une date"
              min={hrInputDate(absence.starts_on)} value={hrInputDate(absence.ends_on)} onChange={value => updateAbsence("ends_on", value ?? "")} />
          </VStack>
        )}
        {mode.kind === "cancel" && (
          <Banner status="warning" title="Retirer cette absence du planning ?" description="L’annulation sera conservée dans le journal d’audit." />
        )}
        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button label={mode.kind === "cancel" ? "Retour" : "Annuler"} variant="secondary" onClick={onClose} isDisabled={saving} />
          <Button label={mode.kind === "cancel" ? "Confirmer l’annulation" : "Enregistrer"}
            variant={mode.kind === "cancel" ? "destructive" : "primary"} isLoading={saving} clickAction={submit} />
        </HStack>
      </VStack>
    </WorkspaceFormDrawer>
  );
}
