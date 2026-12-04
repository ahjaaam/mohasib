"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { payrollAmountKeys, payrollAmounts, payrollHourKeys, payrollHours, preparationDecimal, type PayrollInput } from "@/lib/payroll-preparation";
import { savePayrollPreparation } from "./actions";
import { absenceKinds, employeeName, type Absence, type Employee } from "@/lib/workspace-hr";
import { formatCurrency, formatDate } from "@/lib/utils";

export default function PayrollPreparationDrawer({ employee, input, contract, month, monthLabel, absences, onClose }: {
  employee: Employee;
  input: PayrollInput | undefined;
  contract: { amount: number | null };
  month: string;
  monthLabel: string;
  absences: Absence[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [fields, setFields] = useState(() => Object.fromEntries(
    [...payrollHourKeys, ...payrollAmountKeys].map(key => [key, preparationDecimal(input?.[key])]),
  ));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function field(key: string, label: string) {
    return <TextInput key={key} label={label} isRequired={key === "regular_hours"} inputMode="decimal" value={fields[key]} isDisabled={saving}
      onChange={value => setFields(current => ({ ...current, [key]: value }))} />;
  }

  async function submit() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await savePayrollPreparation({ employee: employee.id, month, revision: input?.revision ?? null, fields });
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
      onClose();
    } catch {
      setError("Impossible d’enregistrer les variables. Réessayez.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <WorkspaceFormDrawer open saving={saving} onClose={onClose} title="Variables du mois"
      subtitle={`${employeeName(employee)} · ${monthLabel}`}>
      <VStack gap={5}>
        {error && <Banner status="error" title={error} />}
        <VStack as="section" aria-labelledby="preparation-hours" gap={3}>
          <Heading id="preparation-hours" level={5} accessibilityLevel={2}>Temps de travail</Heading>
          <Text type="supporting">Saisissez les heures en décimal. Par exemple, 7 h 30 s’écrit 7,50.</Text>
          {payrollHourKeys.map(key => field(key, payrollHours[key]))}
        </VStack>
        <VStack as="section" aria-labelledby="preparation-amounts" gap={3}>
          <Heading id="preparation-amounts" level={5} accessibilityLevel={2}>Montants en MAD</Heading>
          <Text type="supporting">{contract.amount !== null
            ? `Base du contrat : ${formatCurrency(contract.amount / 100)}. Laissez le champ de base vide pour reprendre cette valeur.`
            : "Renseignez la base pour ce mois. Une entrée, une sortie ou un changement de contrat en cours de mois doit être vérifié par la paie."}</Text>
          {payrollAmountKeys.map(key => field(key, payrollAmounts[key]))}
        </VStack>
        <VStack as="section" aria-labelledby="preparation-absences" gap={2}>
          <Heading id="preparation-absences" level={5} accessibilityLevel={2}>Absences enregistrées</Heading>
          {absences.length ? absences.map(absence => (
            <Text key={absence.id}>{absenceKinds[absence.kind]} · {formatDate(absence.starts_on)} au {formatDate(absence.ends_on)}</Text>
          )) : <Text>Aucune pour ce mois.</Text>}
        </VStack>
        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button label="Annuler" variant="secondary" onClick={onClose} isDisabled={saving} />
          <Button label="Enregistrer les variables" variant="primary" isLoading={saving} clickAction={submit} />
        </HStack>
      </VStack>
    </WorkspaceFormDrawer>
  );
}
