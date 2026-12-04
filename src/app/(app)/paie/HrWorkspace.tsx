"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { DateInput } from "@astryxdesign/core/DateInput";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Table, type TableColumn } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import { payrollPreparationIssues } from "@/lib/payslip-register";
import { ROUTES } from "@/lib/routes";
import { formatDate } from "@/lib/utils";
import PayrollPreparationDrawer from "./PayrollPreparationDrawer";
import HrDrawer, { type HrDrawerMode } from "./HrDrawer";
import { absenceKinds, employeeName, hrHref, hrInputDate, hrTabs, isEmployed, payrollPreparationBase, type Employee, type HrSnapshot, type HrTab, type hrMonth } from "@/lib/workspace-hr";

const monthFormat = new Intl.DateTimeFormat("fr-MA", { month: "long", year: "numeric", timeZone: "UTC" });
const emptyLabels: Record<HrTab, string> = {
  equipe: "Aucun salarié enregistré.",
  absences: "Aucune absence enregistrée pour ce mois.",
  disponibilites: "Aucun salarié en poste à cette date.",
  paie: "Aucun salarié en poste pendant ce mois.",
  bulletins: "Aucun bulletin pour ce mois.",
};

type TableRow = { id: string; name: string; details: string; status?: string; absenceCount?: number; hasCompleteInputs?: boolean; actions?: React.ReactNode };

export default function HrWorkspace({ tab, data, writable, today, day, month, selectedEmployee }: {
  tab: Exclude<HrTab, "bulletins">;
  data: HrSnapshot;
  writable: boolean;
  today: string;
  day: string;
  month: ReturnType<typeof hrMonth>;
  selectedEmployee?: string;
}) {
  const router = useRouter();
  const [drawer, setDrawer] = useState<HrDrawerMode | null>(null);
  const [payrollEmployee, setPayrollEmployee] = useState<Employee | null>(() =>
    writable && selectedEmployee
      ? data.employees.find(employee => employee.id === selectedEmployee && isEmployed(employee, month.from, month.to)) ?? null
      : null);
  const { employees, absences, inputs = [], employment = [] } = data;
  const byId = new Map(employees.map(employee => [employee.id, employee]));
  const absencesByEmployee = Map.groupBy(absences, absence => absence.employee_id);
  const employmentByEmployee = new Map(employment.map(record => [record.employee_id, record]));
  const inputByEmployee = new Map(inputs.map(input => [input.employee_id, input]));
  const monthLabel = monthFormat.format(new Date(`${month.from}T00:00:00Z`));
  const monthKey = month.from.slice(0, 7);
  const employeeHref = hrHref("equipe");
  const rows: TableRow[] = [];
  let detailsHeader = "Poste et service";
  let statusHeader = "Statut";

  if (tab === "absences") {
    detailsHeader = "Période";
    statusHeader = "Type d’absence";
    for (const absence of absences) {
      const employee = byId.get(absence.employee_id);
      if (!employee) continue;
      rows.push({
        id: absence.id,
        name: employeeName(employee),
        details: absence.starts_on === absence.ends_on
          ? formatDate(absence.starts_on)
          : `${formatDate(absence.starts_on)} au ${formatDate(absence.ends_on)}`,
        status: absenceKinds[absence.kind],
        actions: writable && <Button label="Annuler" size="sm" variant="secondary" onClick={() => setDrawer({ kind: "cancel", absence })} />,
      });
    }
  } else {
    if (tab === "paie") statusHeader = "Points à vérifier";
    for (const employee of employees) {
      if (tab === "disponibilites" && !isEmployed(employee, day)) continue;
      if (tab === "paie" && !isEmployed(employee, month.from, month.to)) continue;
      const employeeAbsences = absencesByEmployee.get(employee.id) ?? [];
      const employmentRecord = employmentByEmployee.get(employee.id);
      const input = inputByEmployee.get(employee.id);
      const issues = tab === "paie" ? payrollPreparationIssues(employee, employmentRecord, input, month.from, month.to) : [];
      const assignment = employmentRecord?.versions.at(-1) ?? employee.current_assignment ?? employee;
      const status = tab === "equipe"
        ? employee.hired_on > today ? "À venir" : isEmployed(employee, today) ? "En poste" : "Sorti"
        : tab === "disponibilites" ? employeeAbsences.length ? "Absent" : "Sans absence enregistrée"
          : issues.join(" · ") || "Données complètes";
      rows.push({
        id: employee.id,
        name: employeeName(employee),
        details: [assignment.position, assignment.department].filter(Boolean).join(" · "),
        status,
        hasCompleteInputs: issues.length === 0,
        absenceCount: employeeAbsences.length,
        actions: tab === "disponibilites" ? null : (
          <HStack wrap="wrap" gap={1}>
            <Button as={Link} href={ROUTES.RH_EMPLOYEE(employee.id)} label="Fiche salarié" size="sm" variant="secondary" />
            {writable && (tab === "paie"
              ? <Button label={input ? "Modifier les variables" : "Saisir les variables"} size="sm" variant="secondary"
                onClick={() => setPayrollEmployee(employee)} />
              : <Button as={Link} href={ROUTES.RH_EMPLOYEE(employee.id, { edit: "profile" })}
                label="Modifier la fiche" size="sm" variant="secondary" />)}
          </HStack>
        ),
      });
    }
  }

  const preparedEmployeeCount = tab === "paie" ? rows.filter(row => row.hasCompleteInputs).length : 0;

  const columns: TableColumn<TableRow>[] = [
    { key: "name", header: "Salarié" },
    { key: "details", header: detailsHeader },
    { key: "status", header: statusHeader },
  ];
  if (tab === "paie") columns.push({ key: "absenceCount", header: "Absences", align: "end" });
  if (tab !== "disponibilites" && (tab !== "absences" || writable)) {
    columns.push({ key: "actions", header: "Actions", renderCell: row => row.actions });
  }

  return (
    <VStack as="section" aria-labelledby="hr-title" gap={4}>
      <HStack align="center" justify="between" wrap="wrap" gap={3}>
        <Heading id="hr-title" level={3} accessibilityLevel={1}>{hrTabs[tab].title}</Heading>
        {tab === "paie" && rows.length > 0 && <Button href={`${ROUTES.PAIE_EXPORT_PREPARATION}?mois=${monthKey}`}
          label="Exporter la préparation (CSV)" variant="primary" />}
        {tab === "equipe" && writable && <Button label="Ajouter un salarié" variant="primary" onClick={() => setDrawer({ kind: "employee" })} />}
        {tab === "absences" && writable && employees.length > 0 && <Button label="Enregistrer une absence" variant="primary"
          onClick={() => setDrawer({ kind: "absence" })} />}
      </HStack>
      {!writable && <Banner status="info" title="Consultation seule" description="Votre abonnement a expiré." />}
      {(tab === "absences" || tab === "paie") && (
        <HStack align="center" wrap="wrap" gap={2} aria-label="Mois affiché">
          <Button as={Link} href={hrHref(tab, { month: month.previous })} label="Mois précédent" variant="secondary" size="sm" />
          <Text weight="bold">{monthLabel}</Text>
          <Button as={Link} href={hrHref(tab, { month: month.next })} label="Mois suivant" variant="secondary" size="sm" />
        </HStack>
      )}
      {tab === "disponibilites" && <DateInput label="Date du planning" format="system_date" placeholder="Sélectionner une date"
        value={hrInputDate(day)} onChange={value => { if (value) router.push(hrHref(tab, { date: value })); }} />}
      {tab === "paie" && rows.length > 0 && (
        <Text type="supporting">{preparedEmployeeCount} sur {rows.length} dossiers avec des données de préparation complètes. Vérifiez les points signalés avant de remettre l’export au comptable.</Text>
      )}
      {tab === "paie" && employees.length === 0 && writable && (
        <HStack hAlign="start"><Button label="Ajouter un salarié" variant="primary" onClick={() => setDrawer({ kind: "employee" })} /></HStack>
      )}
      {tab === "absences" && employees.length === 0 ? (
        <VStack hAlign="start" gap={2}>
          <Text>Ajoutez un salarié avant d’enregistrer une absence.</Text>
          <Button as={Link} href={employeeHref} variant="secondary" label="Ouvrir l’équipe" />
        </VStack>
      ) : rows.length > 0 ? (
        <Table data={rows} columns={columns} idKey="id" dividers="rows" />
      ) : <Text>{emptyLabels[tab]}</Text>}
      {tab === "paie" && (
        <HStack wrap="wrap" gap={2}>
          <Button as={Link} href={hrHref("bulletins", { month: monthKey })} label="Ouvrir les bulletins du mois" variant="secondary" />
          <Button as={Link} href={hrHref("absences", { month: monthKey })} label="Voir les absences du mois" variant="secondary" />
        </HStack>
      )}
      {drawer && <HrDrawer mode={drawer} employees={employees} defaultDate={tab === "absences" && !today.startsWith(monthKey) ? month.from : today}
        onClose={() => setDrawer(null)} />}
      {payrollEmployee && <PayrollPreparationDrawer employee={payrollEmployee} input={inputByEmployee.get(payrollEmployee.id)}
        contract={payrollPreparationBase(payrollEmployee, employmentByEmployee.get(payrollEmployee.id), undefined, month.from, month.to)}
        month={monthKey} monthLabel={monthLabel} absences={absencesByEmployee.get(payrollEmployee.id) ?? []}
        onClose={() => setPayrollEmployee(null)} />}
    </VStack>
  );
}
