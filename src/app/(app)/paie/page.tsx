import { z } from "zod";
import { notFound } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import AccessRestricted from "@/components/AccessRestricted";
import { businessDate, isFinancialDate } from "@/lib/finance/period";
import { getWorkspaceHrAccess, readEmployeeFile, readPayrollPreparation, readPayslipRegister } from "@/lib/workspace-hr.server";
import EmployeeFile from "./EmployeeFile";
import PayslipRegister from "./PayslipRegister";
import HrWorkspace from "./HrWorkspace";
import { hrHref, hrMonth, isHrMonth, type HrSnapshot, type HrTab } from "@/lib/workspace-hr";

type Params = { tab?: string | string[]; month?: string | string[]; date?: string | string[]; employee?: string | string[]; edit?: string | string[] };

export default async function PayrollPage({ searchParams }: { searchParams: Promise<Params> }) {
  const access = await getWorkspaceHrAccess();
  if (!access) return <AccessRestricted />;

  const params = await searchParams;
  const tab: HrTab = params.tab === "equipe" || params.tab === "absences" || params.tab === "disponibilites" || params.tab === "bulletins" ? params.tab : "paie";
  const today = businessDate();
  if (tab === "equipe" && params.employee !== undefined) {
    const employeeId = z.uuid().safeParse(params.employee);
    if (!employeeId.success) notFound();
    const editor = params.edit === "profile" || params.edit === "cnss" ? params.edit : undefined;
    const returnHref = isHrMonth(params.month) ? hrHref("bulletins", { month: params.month }) : undefined;
    const { file, error } = await readEmployeeFile(access, employeeId.data);
    if (!error && !file) notFound();
    return (
      <Layout content={
        <LayoutContent isScrollable={false}>
          {error || !file ? <Banner status="error" title="Impossible de charger la fiche salarié"
            description={error?.code === "PGRST202" ? "La base de données doit être mise à jour pour ouvrir les fiches salariés." : "Actualisez la page pour réessayer."} />
            : <EmployeeFile key={`${employeeId.data}:${editor ?? ""}:${returnHref ?? ""}`} file={file}
              today={today} writable={access.writable} editor={editor} returnHref={returnHref} />}
        </LayoutContent>
      } />
    );
  }

  const day = isFinancialDate(params.date) ? params.date : today;
  const month = hrMonth(typeof params.month === "string" ? params.month : undefined, today);
  if (tab === "bulletins") {
    const result = await readPayslipRegister(access, month.from);
    const pendingMigration = result.error?.code === "PGRST202";
    const snapshot = pendingMigration ? (await readPayrollPreparation(access, month.from)).snapshot : result.snapshot;
    return (
      <Layout content={
        <LayoutContent isScrollable={false}>
          {snapshot ? <PayslipRegister key={month.from} data={snapshot} month={month} today={today} writable={access.writable} available={!pendingMigration} />
            : <Banner status="error" title="Impossible de charger les bulletins de paie" description="Actualisez la page pour réessayer." />}
        </LayoutContent>
      } />
    );
  }

  const result = tab === "paie"
    ? await readPayrollPreparation(access, month.from)
    : tab === "absences"
      ? await access.db.rpc("read_workspace_hr", {
        p_company: access.company, p_actor: access.actor, p_from: month.from, p_to: month.to,
      }).then(({ data, error }) => ({ snapshot: data as HrSnapshot | null, error }))
      : await access.db.rpc("read_workspace_hr_as_of", {
        p_company: access.company, p_actor: access.actor, p_day: day,
      }).then(({ data, error }) => ({ snapshot: data as HrSnapshot | null, error }));
  const { snapshot, error } = result;
  const selectedEmployee = tab === "paie" && typeof params.employee === "string" ? params.employee : undefined;
  const unavailable = error?.code === "PGRST202";

  return (
    <Layout content={
      <LayoutContent isScrollable={false}>
        {error || !snapshot
          ? <Banner status="error" title="Impossible de charger les ressources humaines"
            description={unavailable ? "La base de données doit être mise à jour avant d’utiliser la rubrique." : "Actualisez la page pour réessayer."} />
          : <HrWorkspace key={`${tab}:${month.from}:${day}:${selectedEmployee ?? ""}`} selectedEmployee={selectedEmployee} tab={tab} data={snapshot} writable={access.writable} today={today} day={day} month={month} />}
      </LayoutContent>
    } />
  );
}
