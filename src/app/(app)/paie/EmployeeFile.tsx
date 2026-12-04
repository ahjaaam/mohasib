"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, type TableColumn } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import frenchMessages from "@astryxdesign/core/locales/fr-FR.generated.js";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { preparationDecimal } from "@/lib/payroll-preparation";
import { ROUTES } from "@/lib/routes";
import { formatCurrency, formatDate } from "@/lib/utils";
import { contractKinds, employeeName, hrInputDate, isEmployed, type EmployeeFile as FileData, type EmploymentVersion } from "@/lib/workspace-hr";
import { saveEmployeeCnssNumber, saveEmploymentVersion } from "./actions";
import HrDrawer from "./HrDrawer";

type ContractRow = {
  id: string;
  start: string;
  contract: string;
  assignment: string;
  gross: string;
  reason: string;
  actions?: React.ReactNode;
};

type Editor = "profile" | "cnss";

export default function EmployeeFile({ file, today, writable, editor, returnHref }: {
  file: FileData;
  today: string;
  writable: boolean;
  editor?: Editor;
  returnHref?: string;
}) {
  const [drawer, setDrawer] = useState<Editor | "new" | EmploymentVersion | null>(writable ? editor ?? null : null);
  const { employee, versions, cnssNumber } = file;
  const currentVersions = Array.from(Map.groupBy(versions, version => version.effective_on).values(), group => group[0]);
  const currentIds = new Set(currentVersions.map(version => version.id));
  const applicable = currentVersions.find(version => version.effective_on <= today);
  const employed = isEmployed(employee, today);
  const status = employee.hired_on > today ? "À venir" : employed ? "En poste" : "Sorti";
  const active = employed && applicable && (!applicable.contract_end_on || applicable.contract_end_on >= today)
    ? applicable : null;
  const profileDetails = [
    { label: "Poste", value: employee.position },
    { label: "Service", value: employee.department || "Non renseigné" },
    { label: "Date d’embauche", value: formatDate(employee.hired_on) },
    { label: "Dernier jour d’emploi", value: employee.ended_on ? formatDate(employee.ended_on) : "Non renseigné" },
  ];
  const rows: ContractRow[] = versions.map(version => ({
    id: version.id,
    start: formatDate(version.effective_on),
    contract: [contractKinds[version.contract_kind], version.part_time ? "Temps partiel" : "Temps plein",
      version.contract_end_on ? `Fin le ${formatDate(version.contract_end_on)}` : null,
      version.trial_end_on ? `Fin d’essai le ${formatDate(version.trial_end_on)}` : null].filter(Boolean).join(" · "),
    assignment: [version.position, version.department, version.cost_center].filter(Boolean).join(" · "),
    gross: formatCurrency(version.gross_monthly_centimes / 100),
    reason: `${version.reason} · Version ${version.revision}, saisie le ${formatDate(version.recorded_at)}`,
    actions: writable && currentIds.has(version.id)
      ? <Button label="Corriger" variant="secondary" size="sm" onClick={() => setDrawer(version)} />
      : null,
  }));
  const columns: TableColumn<ContractRow>[] = [
    { key: "start", header: "Date d’effet" },
    { key: "contract", header: "Contrat" },
    { key: "assignment", header: "Affectation" },
    { key: "gross", header: "Brut mensuel", align: "end" },
    { key: "reason", header: "Motif et version" },
  ];
  if (writable) columns.push({ key: "actions", header: "Actions", renderCell: row => row.actions });

  return (
    <VStack as="section" aria-labelledby="employee-file-title" gap={5}>
      <HStack hAlign="start" wrap="wrap" gap={2}>
        <Button as={Link} href={returnHref ?? ROUTES.RH_EQUIPE} label={returnHref ? "Retour aux bulletins" : "Retour à l’équipe"}
          variant="secondary" size="sm" />
      </HStack>
      <HStack justify="between" align="center" wrap="wrap" gap={3}>
        <VStack gap={1}>
          <Heading id="employee-file-title" level={3} accessibilityLevel={1}>{employeeName(employee)}</Heading>
          <Text type="supporting">{status}</Text>
        </VStack>
        {writable && <Button label="Modifier la fiche" variant="primary" onClick={() => setDrawer("profile")} />}
      </HStack>

      {!writable && <Banner status="info" title="Fiche en consultation seule"
        description="Votre abonnement a expiré. Les informations du salarié restent consultables." />}

      <VStack as="section" aria-labelledby="employee-cnss-title" gap={2}>
        <Heading id="employee-cnss-title" level={5} accessibilityLevel={2}>Immatriculation CNSS</Heading>
        {writable && !cnssNumber ? <Banner status="warning" title="Numéro CNSS manquant"
          description="Renseignez l’immatriculation du salarié pour générer ses bulletins de paie."
          endContent={<Button label="Renseigner le numéro CNSS" variant="primary" size="sm" onClick={() => setDrawer("cnss")} />} />
          : <HStack align="center" wrap="wrap" gap={3}>
            <Text hasTabularNumbers>{cnssNumber ?? "Numéro non renseigné"}</Text>
            {writable && <Button label="Modifier le numéro CNSS" size="sm" variant="secondary" onClick={() => setDrawer("cnss")} />}
          </HStack>}
      </VStack>

      <VStack as="section" aria-labelledby="employee-information-title" gap={2}>
        <Heading id="employee-information-title" level={5} accessibilityLevel={2}>Informations d’emploi</Heading>
        <HStack wrap="wrap" gap={5} align="start">
          {profileDetails.map(({ label, value }) => <VStack key={label} gap={0.5}>
            <Text type="supporting">{label}</Text>
            <Text wordBreak="break-word">{value}</Text>
          </VStack>)}
        </HStack>
      </VStack>

      <VStack as="section" aria-labelledby="employee-history-title" gap={3}>
        <HStack justify="between" align="center" wrap="wrap" gap={3}>
          <Heading id="employee-history-title" level={5} accessibilityLevel={2}>Historique des contrats et avenants</Heading>
          {writable && <Button label={versions.length ? "Ajouter un avenant" : "Ajouter un contrat"}
            variant="secondary" onClick={() => setDrawer("new")} />}
        </HStack>
        {active && <Text>Contrat en cours · {[contractKinds[active.contract_kind], active.part_time ? "Temps partiel" : "Temps plein",
          active.position, active.department, `${formatCurrency(active.gross_monthly_centimes / 100)} brut par mois`].filter(Boolean).join(" · ")}</Text>}
        {rows.length ? <Table data={rows} columns={columns} idKey="id" dividers="rows" /> : (
          <Text>Aucun contrat enregistré. Ajoutez le contrat du salarié pour retrouver son salaire de base dans la préparation de la paie.</Text>
        )}
      </VStack>

      {writable && drawer && <InternationalizationProvider locale="fr-MA" messages={{ "fr-MA": frenchMessages }}>
        {drawer === "profile" ? <HrDrawer mode={{ kind: "employee", employee }} employees={[employee]} defaultDate={today}
          onClose={() => setDrawer(null)} /> : drawer === "cnss" ? <EmployeeCnssDrawer file={file} onClose={() => setDrawer(null)} />
          : <EmploymentDrawer file={file} today={today} correction={drawer === "new" ? undefined : drawer}
            template={applicable ?? currentVersions.at(-1)} onClose={() => setDrawer(null)} />}
      </InternationalizationProvider>}
    </VStack>
  );
}

function EmployeeCnssDrawer({ file, onClose }: { file: FileData; onClose: () => void }) {
  const router = useRouter();
  const [number, setNumber] = useState(file.cnssNumber ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await saveEmployeeCnssNumber({ employeeId: file.employee.id, number });
      if (result.error) { setError(result.error); return; }
      router.refresh();
      onClose();
    } catch {
      setError("Impossible d’enregistrer le numéro CNSS.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <WorkspaceFormDrawer open saving={saving} onClose={onClose} title="Immatriculation CNSS" subtitle={employeeName(file.employee)}>
      <VStack gap={4}>
        {error && <Banner status="error" title={error} />}
        <TextInput label="Numéro d’immatriculation du salarié" value={number} onChange={setNumber}
          inputMode="numeric" autoComplete="off" isDisabled={saving} />
        <HStack hAlign="end" wrap="wrap" gap={2}>
          <Button label="Annuler" variant="secondary" onClick={onClose} isDisabled={saving} />
          <Button label="Enregistrer" variant="primary" clickAction={save} isLoading={saving}
            isDisabled={number.trim() === (file.cnssNumber ?? "")} />
        </HStack>
      </VStack>
    </WorkspaceFormDrawer>
  );
}

function EmploymentDrawer({ file, today, correction, template, onClose }: {
  file: FileData;
  today: string;
  correction?: EmploymentVersion;
  template?: EmploymentVersion;
  onClose: () => void;
}) {
  const router = useRouter();
  const { employee } = file;
  const previous = correction ?? template;
  const initialDate = !template || today < employee.hired_on ? employee.hired_on
    : employee.ended_on && today > employee.ended_on ? employee.ended_on : today;
  const [id] = useState(() => crypto.randomUUID());
  const [fields, setFields] = useState({
    effective_on: correction?.effective_on ?? initialDate,
    contract_kind: previous?.contract_kind ?? "cdi",
    part_time: previous?.part_time ?? false,
    position: previous?.position ?? employee.position,
    department: previous?.department ?? employee.department,
    cost_center: previous?.cost_center ?? "",
    gross: preparationDecimal(previous?.gross_monthly_centimes),
    contract_end_on: correction?.contract_end_on ?? (template?.contract_end_on && template.contract_end_on >= initialDate ? template.contract_end_on : ""),
    trial_end_on: correction?.trial_end_on ?? "",
    reason: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function set<K extends keyof typeof fields>(key: K, value: (typeof fields)[K]) {
    setFields(current => ({ ...current, [key]: value }));
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const result = await saveEmploymentVersion({
        ...fields, id, employeeId: employee.id, previousId: correction?.id ?? null,
        contract_end_on: fields.contract_end_on || null, trial_end_on: fields.trial_end_on || null,
      });
      if (result.error) { setError(result.error); return; }
      router.refresh();
      onClose();
    } catch {
      setError("Impossible d’enregistrer la version du contrat.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <WorkspaceFormDrawer open saving={saving} onClose={onClose}
      title={correction ? "Corriger la version" : template ? "Ajouter un avenant" : "Ajouter un contrat"} subtitle={employeeName(employee)}>
      <VStack gap={4}>
        {error && <Banner status="error" title={error} />}
        <DateInput label="Date d’effet" format="system_date" placeholder="Sélectionner une date" isRequired
          isDisabled={saving || Boolean(correction)} value={hrInputDate(fields.effective_on)} min={hrInputDate(employee.hired_on)}
          max={hrInputDate(employee.ended_on ?? "")} onChange={date => set("effective_on", date ?? "")} />
        <Selector label="Type de contrat" isDisabled={saving} value={fields.contract_kind}
          options={Object.entries(contractKinds).map(([value, label]) => ({ value, label }))}
          onChange={value => { if (Object.hasOwn(contractKinds, value)) set("contract_kind", value as keyof typeof contractKinds); }} />
        <Selector label="Régime horaire" isDisabled={saving} value={fields.part_time ? "partial" : "full"}
          options={[{ value: "full", label: "Temps plein" }, { value: "partial", label: "Temps partiel" }]}
          onChange={value => set("part_time", value === "partial")} />
        <TextInput label="Poste" isRequired isDisabled={saving} value={fields.position} onChange={value => set("position", value)} />
        <TextInput label="Service" isDisabled={saving} value={fields.department} onChange={value => set("department", value)} />
        <TextInput label="Centre de coûts" isDisabled={saving} value={fields.cost_center} onChange={value => set("cost_center", value)} />
        <TextInput label="Salaire brut mensuel (MAD)" isRequired inputMode="decimal" isDisabled={saving}
          value={fields.gross} onChange={value => set("gross", value)} />
        <DateInput label="Dernier jour du contrat" format="system_date" placeholder="Sélectionner une date" hasClear isDisabled={saving}
          value={hrInputDate(fields.contract_end_on)} min={hrInputDate(fields.effective_on)} onChange={date => set("contract_end_on", date ?? "")} />
        <DateInput label="Dernier jour de la période d’essai" format="system_date" placeholder="Sélectionner une date" hasClear isDisabled={saving}
          value={hrInputDate(fields.trial_end_on)} min={hrInputDate(fields.effective_on)} onChange={date => set("trial_end_on", date ?? "")} />
        <TextInput label="Motif du changement" isRequired isDisabled={saving} value={fields.reason} onChange={value => set("reason", value)} />
        <HStack hAlign="end" wrap="wrap" gap={2}>
          <Button label="Annuler" variant="secondary" onClick={onClose} isDisabled={saving} />
          <Button label="Enregistrer la version" variant="primary" clickAction={save} isLoading={saving} />
        </HStack>
      </VStack>
    </WorkspaceFormDrawer>
  );
}
