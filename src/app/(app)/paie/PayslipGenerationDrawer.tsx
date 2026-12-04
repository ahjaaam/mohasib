"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { toMinorUnits } from "@/lib/finance/money";
import { payrollHours, preparationDecimal, type PayrollInput } from "@/lib/payroll-preparation";
import { ROUTES } from "@/lib/routes";
import { employeeName, hrInputDate, type ArchivedPayslip, type Employee, type PayrollEmployment } from "@/lib/workspace-hr";

type MoneyLine = { id: string; label: string; amount: string };
type OvertimeLine = { id: string; label: string; hours: string; premium: string; amount: string };
type Groups = { earnings: MoneyLine[]; benefits: MoneyLine[]; deductions: MoneyLine[] };

const overtimeKeys = ["day_overtime", "night_overtime", "rest_overtime", "holiday_overtime"] as const;
const maxLines = 20;
const moneyGroups = [
  { key: "earnings", title: "Primes et autres gains", add: "Ajouter un gain" },
  { key: "benefits", title: "Avantages en nature", add: "Ajouter un avantage" },
  { key: "deductions", title: "Retenues", add: "Ajouter une retenue" },
] as const;

function confirmedUnits(value: string, label: string) {
  const text = value.trim();
  const ungrouped = /^\d{1,3}(?:\.\d{3}){1,3}(?:,\d{1,2})?$/.test(text) ? text.replace(/\./g, "") : text;
  if (!/^(?:\d{1,10}|\d{1,3}(?:[\u00a0\u202f ]\d{3}){1,3})(?:[.,]\d{1,2})?$/.test(ungrouped)) {
    throw new Error(`${label} doit être un nombre positif ou nul, avec deux décimales au maximum.`);
  }
  return Number(toMinorUnits(ungrouped.replace(/[\u00a0\u202f ]/g, "").replace(",", "."), 2));
}

function initialMoneyLine(label: string, amount?: number): MoneyLine[] {
  return amount ? [{ id: label, label, amount: preparationDecimal(amount) }] : [];
}

export default function PayslipGenerationDrawer({ employee, input, employment, prior, month, monthLabel, today, onClose }: {
  employee: Employee;
  input: PayrollInput | undefined;
  employment: PayrollEmployment | undefined;
  prior: ArchivedPayslip | undefined;
  month: string;
  monthLabel: string;
  today: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [fields, setFields] = useState({
    position: employment?.versions.findLast(version => !version.contract_end_on || version.contract_end_on >= `${month}-01`)?.position ?? "",
    base: preparationDecimal(input?.base_centimes),
    normalHours: preparationDecimal(input?.regular_hours),
    paidDays: "",
    gross: "",
    net: "",
    reason: "",
  });
  const [issuedOn, setIssuedOn] = useState(hrInputDate(today));
  const [overtime, setOvertime] = useState<OvertimeLine[]>(() => overtimeKeys.flatMap(key => input?.[key]
    ? [{ id: key, label: payrollHours[key], hours: preparationDecimal(input[key]), premium: "", amount: "" }]
    : []));
  const [groups, setGroups] = useState<Groups>(() => ({
    earnings: [...initialMoneyLine("Primes", input?.bonus_centimes), ...initialMoneyLine("Commissions", input?.commission_centimes)],
    benefits: [],
    deductions: initialMoneyLine("Acomptes versés", input?.advance_centimes),
  }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [generated, setGenerated] = useState("");

  function field(key: keyof typeof fields, label: string, inputMode?: "decimal") {
    return <TextInput label={label} value={fields[key]} inputMode={inputMode} isRequired isDisabled={saving}
      onChange={value => setFields(current => ({ ...current, [key]: value }))} />;
  }

  function updateOvertime(id: string, key: "hours" | "premium" | "amount", value: string) {
    setOvertime(current => current.map(line => line.id === id ? { ...line, [key]: value } : line));
  }

  function updateGroup(group: keyof Groups, update: (lines: MoneyLine[]) => MoneyLine[]) {
    setGroups(current => ({ ...current, [group]: update(current[group]) }));
  }

  async function generate() {
    if (saving) return;
    setError("");
    setSaving(true);
    try {
      const moneyLines = (group: keyof Groups) => groups[group].map(line => {
        if (!line.label.trim()) throw new Error("Renseignez le libellé de chaque ligne ajoutée.");
        return { label: line.label.trim(), amountCentimes: confirmedUnits(line.amount, "Le montant") };
      });
      if (!fields.position.trim() || !issuedOn || (prior && !fields.reason.trim())) {
        throw new Error("Renseignez la catégorie professionnelle, la date de délivrance et, le cas échéant, le motif de la correction.");
      }
      const amounts = {
        issuedOn,
        baseCentimes: confirmedUnits(fields.base, "Le salaire de base"),
        normalHoursHundredths: confirmedUnits(fields.normalHours, "Le nombre d’heures normales"),
        paidDaysHundredths: confirmedUnits(fields.paidDays, "Le nombre de jours rémunérés"),
        overtime: overtime.map(line => ({
          hoursHundredths: confirmedUnits(line.hours, "Le nombre d’heures supplémentaires"),
          premiumBps: confirmedUnits(line.premium, "Le taux de majoration"),
          amountCentimes: confirmedUnits(line.amount, "Le montant des heures supplémentaires"),
        })),
        earnings: moneyLines("earnings"),
        benefits: moneyLines("benefits"),
        deductions: moneyLines("deductions"),
        confirmedGrossCentimes: confirmedUnits(fields.gross, "Le salaire brut"),
        confirmedNetCentimes: confirmedUnits(fields.net, "Le salaire net à payer"),
      };
      const response = await fetch(ROUTES.PAIE_BULLETIN_GENERATE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employee: employee.id, month, previous: prior?.id ?? null,
          reason: fields.reason.trim(), position: fields.position.trim(), amounts }),
      }).catch(() => null);
      const result = await response?.json().catch(() => null);
      if (!response?.ok || typeof result?.id !== "string") {
        throw new Error(result?.error ?? "Impossible de générer le bulletin. Réessayez.");
      }
      setGenerated(result.id);
      router.refresh();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "Impossible de générer le bulletin. Réessayez.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <WorkspaceFormDrawer open saving={saving} onClose={onClose} title={prior ? "Générer une correction" : "Générer un bulletin"}
      subtitle={`${employeeName(employee)} · ${monthLabel}`}>
      {generated ? <VStack gap={4}>
        <Banner status="success" title="Bulletin généré et archivé" role="status" />
        <HStack hAlign="end" gap={2} wrap="wrap">
          <Button label="Fermer" variant="secondary" onClick={onClose} />
          <Button label="Télécharger le PDF" variant="primary" href={ROUTES.PAIE_BULLETIN_FICHIER(generated)} />
        </HStack>
      </VStack> : <VStack gap={5}>
        <Text type="supporting">Reprenez les montants validés de la paie. Vérifiez les valeurs préremplies avant de générer le PDF.</Text>
        {field("position", "Catégorie professionnelle")}
        <DateInput label="Date de délivrance" value={issuedOn} onChange={setIssuedOn} max={hrInputDate(today)}
          placeholder="JJ/MM/AAAA" isRequired isDisabled={saving} />
        <VStack as="section" aria-labelledby="payslip-paid-time" gap={3}>
          <Heading id="payslip-paid-time" level={5} accessibilityLevel={2}>Temps rémunéré et salaire de base</Heading>
          {field("paidDays", "Jours rémunérés", "decimal")}
          {field("normalHours", "Heures rémunérées au taux normal", "decimal")}
          {field("base", "Salaire de base (MAD)", "decimal")}
        </VStack>
        <VStack as="section" aria-labelledby="payslip-overtime" gap={3}>
          <Heading id="payslip-overtime" level={5} accessibilityLevel={2}>Heures supplémentaires</Heading>
          {overtime.map((line, index) => <VStack key={line.id} gap={2}>
            <Text weight="bold">{line.label || `Heures supplémentaires ${index + 1}`}</Text>
            <TextInput label="Heures rémunérées" inputMode="decimal" value={line.hours} isRequired isDisabled={saving}
              onChange={value => updateOvertime(line.id, "hours", value)} />
            <TextInput label="Majoration (%)" inputMode="decimal" value={line.premium} isRequired isDisabled={saving}
              onChange={value => updateOvertime(line.id, "premium", value)} />
            <TextInput label="Montant confirmé (MAD)" inputMode="decimal" value={line.amount} isRequired isDisabled={saving}
              onChange={value => updateOvertime(line.id, "amount", value)} />
            <HStack hAlign="start"><Button label="Retirer ces heures" variant="secondary" size="sm" isDisabled={saving}
              onClick={() => setOvertime(current => current.filter(row => row.id !== line.id))} /></HStack>
          </VStack>)}
          <HStack hAlign="start"><Button label="Ajouter des heures supplémentaires" variant="secondary" size="sm" isDisabled={saving || overtime.length >= maxLines}
            onClick={() => setOvertime(current => [...current, { id: crypto.randomUUID(), label: "", hours: "", premium: "", amount: "" }])} /></HStack>
        </VStack>
        {moneyGroups.map(({ key, title, add }) => <VStack as="section" key={key} aria-labelledby={`payslip-${key}`} gap={3}>
          <Heading id={`payslip-${key}`} level={5} accessibilityLevel={2}>{title}</Heading>
          {groups[key].map(line => <VStack key={line.id} gap={2}>
            <TextInput label="Libellé" value={line.label} isRequired isDisabled={saving}
              onChange={value => updateGroup(key, lines => lines.map(row => row.id === line.id ? { ...row, label: value } : row))} />
            <TextInput label="Montant (MAD)" inputMode="decimal" value={line.amount} isRequired isDisabled={saving}
              onChange={value => updateGroup(key, lines => lines.map(row => row.id === line.id ? { ...row, amount: value } : row))} />
            <HStack hAlign="start"><Button label="Retirer cette ligne" variant="secondary" size="sm" isDisabled={saving}
              onClick={() => updateGroup(key, lines => lines.filter(row => row.id !== line.id))} /></HStack>
          </VStack>)}
          <HStack hAlign="start"><Button label={add} variant="secondary" size="sm" isDisabled={saving || groups[key].length >= maxLines}
            onClick={() => updateGroup(key, lines => [...lines, { id: crypto.randomUUID(), label: "", amount: "" }])} /></HStack>
        </VStack>)}
        <VStack as="section" aria-labelledby="payslip-confirmed-totals" gap={3}>
          <Heading id="payslip-confirmed-totals" level={5} accessibilityLevel={2}>Totaux validés</Heading>
          {field("gross", "Salaire brut confirmé (MAD)", "decimal")}
          {field("net", "Salaire net à payer confirmé (MAD)", "decimal")}
          {prior && field("reason", "Motif de la correction")}
        </VStack>
        {error && <Banner status="error" title={error} role="alert" />}
        <HStack hAlign="end" gap={2} wrap="wrap">
          <Button label="Annuler" variant="secondary" onClick={onClose} isDisabled={saving} />
          <Button label="Générer et archiver le PDF" variant="primary" clickAction={generate} isLoading={saving} />
        </HStack>
      </VStack>}
    </WorkspaceFormDrawer>
  );
}
