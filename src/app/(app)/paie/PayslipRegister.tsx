"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FileInput } from "@astryxdesign/core/FileInput";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Item } from "@astryxdesign/core/Item";
import { Table, type TableColumn } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import frenchMessages from "@astryxdesign/core/locales/fr-FR.generated.js";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { PAYSLIP_MAX_BYTES, payrollPreparationIssues } from "@/lib/payslip-register";
import { ROUTES } from "@/lib/routes";
import { formatDate } from "@/lib/utils";
import { employeeName, hrHref, isEmployed, type ArchivedPayslip, type Employee, type HrSnapshot, type hrMonth } from "@/lib/workspace-hr";
import PayslipGenerationDrawer from "./PayslipGenerationDrawer";

const months = new Intl.DateTimeFormat("fr-MA", { month: "long", year: "numeric", timeZone: "UTC" });
type Row = { id: string; employee: string; controls: string; status: string; actions: React.ReactNode };
type Selection = { employee: Employee; versions: ArchivedPayslip[]; mode: "archive" | "generate" | "history" };

const columns: TableColumn<Row>[] = [
  { key: "employee", header: "Salarié" },
  { key: "controls", header: "Points à vérifier" },
  { key: "status", header: "Bulletin" },
  { key: "actions", header: "Actions", renderCell: row => row.actions },
];

export default function PayslipRegister({ data, month, today, writable, available }: {
  data: HrSnapshot;
  month: ReturnType<typeof hrMonth>;
  today: string;
  writable: boolean;
  available: boolean;
}) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const canGenerate = writable && available && month.from <= today;
  const monthKey = month.from.slice(0, 7);
  const label = months.format(new Date(`${month.from}T00:00:00Z`));
  const inputs = new Map(data.inputs?.map(input => [input.employee_id, input]));
  const employments = new Map(data.employment?.map(employment => [employment.employee_id, employment]));
  const byEmployee = Map.groupBy(data.payslips ?? [], slip => slip.employee_id);
  const employees = data.employees.filter(employee => byEmployee.has(employee.id) || isEmployed(employee, month.from, month.to));

  const rows: Row[] = employees.map(employee => {
    const versions = byEmployee.get(employee.id) ?? [];
    const latest = versions[0];
    const employed = isEmployed(employee, month.from, month.to);
    const employment = employments.get(employee.id);
    const missingCnss = !employment?.has_cnss;
    const issues = payrollPreparationIssues(employee, employment, inputs.get(employee.id), month.from, month.to);
    return {
      id: employee.id,
      employee: employeeName(employee),
      controls: issues.join(" · ") || "Données de préparation complètes",
      status: latest ? `Archivé · Version ${latest.version}` : available ? "À établir" : "Archive indisponible",
      actions: <HStack wrap="wrap" gap={1}>
        {latest && <Button label="Télécharger" href={ROUTES.PAIE_BULLETIN_FICHIER(latest.id)} variant="secondary" size="sm" />}
        {latest && <Button label="Historique" variant="secondary" size="sm"
          onClick={() => setSelection({ employee, versions, mode: "history" })} />}
        {!latest && canGenerate && employed && missingCnss && <Button as={Link} label="Renseigner le numéro CNSS"
          href={ROUTES.RH_EMPLOYEE(employee.id, { month: monthKey, edit: "cnss" })} variant="primary" size="sm" />}
        {!latest && canGenerate && employed && <Button label="Générer le PDF" variant={missingCnss ? "secondary" : "primary"} size="sm"
          isDisabled={missingCnss} tooltip={missingCnss ? "Renseignez le numéro CNSS du salarié pour générer son bulletin." : undefined}
          onClick={() => setSelection({ employee, versions, mode: "generate" })} />}
        {!latest && writable && available && <Button label="Déposer le PDF" variant="secondary" size="sm"
          onClick={() => setSelection({ employee, versions, mode: "archive" })} />}
        {!latest && writable && employed && <Button as={Link} label="Variables du mois"
          href={hrHref("paie", { month: monthKey, employee: employee.id })} variant="secondary" size="sm" />}
        <Button as={Link} label="Ouvrir la fiche" href={ROUTES.RH_EMPLOYEE(employee.id, { month: monthKey })} variant="secondary" size="sm" />
      </HStack>,
    };
  });

  return (
    <VStack as="section" aria-labelledby="payslip-title" gap={4}>
      <HStack align="center" justify="between" wrap="wrap" gap={3}>
        <Heading id="payslip-title" level={3} accessibilityLevel={1}>Bulletins de paie</Heading>
        <Button as={Link} href={hrHref("paie", { month: monthKey })} label="Ouvrir la préparation du mois" variant="secondary" />
      </HStack>
      <HStack align="center" wrap="wrap" gap={2} aria-label="Mois affiché">
        <Button as={Link} href={hrHref("bulletins", { month: month.previous })} label="Mois précédent" variant="secondary" size="sm" />
        <Text weight="bold">{label}</Text>
        <Button as={Link} href={hrHref("bulletins", { month: month.next })} label="Mois suivant" variant="secondary" size="sm" />
      </HStack>
      {!available && <Banner status="info" title="Activation de l’archive en attente" description="La génération et le dépôt des PDF nécessitent la mise à jour de la base de données." />}
      {available && !writable && <Banner status="info" title="Consultation seule" description="Votre abonnement a expiré." />}
      {available && writable && <Text type="supporting">Générez un bulletin à partir des montants validés de la paie ou déposez un PDF existant.</Text>}

      {rows.length > 0 ? <Table data={rows} columns={columns} idKey="id" dividers="rows" /> : (
        <VStack hAlign="start" gap={2}>
          <Text>Aucun salarié à traiter et aucun bulletin archivé pour ce mois.</Text>
          <Button as={Link} href={ROUTES.RH_EQUIPE} label="Ouvrir l’équipe" variant="secondary" />
        </VStack>
      )}
      {selection?.mode === "history" && (
        <WorkspaceFormDrawer open saving={false} onClose={() => setSelection(null)} title="Historique des bulletins"
          subtitle={`${employeeName(selection.employee)} · ${label}`}>
          <VStack gap={3}>
            {writable && <HStack hAlign="start" wrap="wrap" gap={2}>
              {canGenerate && <Button label="Générer une correction" variant="primary"
                onClick={() => setSelection({ ...selection, mode: "generate" })} />}
              <Button label="Déposer une correction" variant={canGenerate ? "secondary" : "primary"}
                onClick={() => setSelection({ ...selection, mode: "archive" })} />
            </HStack>}
            <VStack as="ul" gap={1}>
              {selection.versions.map(version => (
                <Item as="li" key={version.id} label={`Version ${version.version} · ${formatDate(version.archived_at)}`}
                  description={version.correction_reason ?? "Bulletin archivé"}
                  endContent={<Button label="Télécharger" href={ROUTES.PAIE_BULLETIN_FICHIER(version.id)} variant="secondary" size="sm" />} />
              ))}
            </VStack>
          </VStack>
        </WorkspaceFormDrawer>
      )}
      {selection?.mode === "archive" && (
        <ArchiveDrawer selection={selection} month={monthKey} monthLabel={label} onClose={() => setSelection(null)} />
      )}
      {selection?.mode === "generate" && (
        <InternationalizationProvider locale="fr-MA" messages={{ "fr-MA": frenchMessages }}>
          <PayslipGenerationDrawer employee={selection.employee} prior={selection.versions[0]} month={monthKey} monthLabel={label} today={today}
            input={inputs.get(selection.employee.id)} employment={employments.get(selection.employee.id)} onClose={() => setSelection(null)} />
        </InternationalizationProvider>
      )}
    </VStack>
  );
}

function ArchiveDrawer({ selection, month, monthLabel, onClose }: {
  selection: Selection;
  month: string;
  monthLabel: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const prior = selection.versions[0];

  async function archive() {
    if (!file) return;
    setSaving(true);
    setError("");
    try {
      const form = new FormData();
      form.set("employee", selection.employee.id);
      form.set("month", month);
      form.set("file", file);
      if (prior) {
        form.set("previous", prior.id);
        form.set("reason", reason.trim());
      }
      const result = await fetch(ROUTES.PAIE_BULLETIN_ARCHIVE, { method: "POST", body: form });
      if (!result.ok) {
        const issue = await result.json().catch(() => null);
        setError(issue?.error ?? "Impossible d’archiver le bulletin. Réessayez.");
        return;
      }
      router.refresh();
      onClose();
    } catch {
      setError("Impossible d’archiver le bulletin. Réessayez.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <WorkspaceFormDrawer open saving={saving} onClose={onClose} title={prior ? "Déposer une correction" : "Déposer un bulletin"}
      subtitle={`${employeeName(selection.employee)} · ${monthLabel}`}>
      <VStack gap={4}>
        {error && <Banner status="error" title={error} />}
        <FileInput label="Bulletin du comptable" description="PDF, 4 Mo maximum." mode="dropzone" accept=".pdf,application/pdf"
          placeholder="Sélectionner un PDF" value={file} maxSize={PAYSLIP_MAX_BYTES} isRequired isDisabled={saving}
          onChange={value => setFile(value instanceof File ? value : null)} />
        {prior && <TextInput label="Motif de la correction" value={reason} onChange={setReason} isRequired isDisabled={saving} />}
        <HStack hAlign="end" wrap="wrap" gap={2}>
          <Button label="Annuler" variant="secondary" onClick={onClose} isDisabled={saving} />
          <Button label="Archiver le bulletin" variant="primary" clickAction={archive} isLoading={saving}
            isDisabled={!file || Boolean(prior && !reason.trim())} />
        </HStack>
      </VStack>
    </WorkspaceFormDrawer>
  );
}
