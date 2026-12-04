import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hrMonth, type Employee } from "../../../lib/workspace-hr";
import PayslipRegister from "./PayslipRegister";

vi.mock("@/components/WorkspaceFormDrawer", async () => import("../../../components/WorkspaceFormDrawer"));
vi.mock("@/lib/payslip-register", async () => import("../../../lib/payslip-register"));
vi.mock("@/lib/routes", async () => import("../../../lib/routes"));
vi.mock("@/lib/utils", async () => import("../../../lib/utils"));
vi.mock("@/lib/workspace-hr", async () => import("../../../lib/workspace-hr"));
vi.mock("@/lib/finance/money", async () => import("../../../lib/finance/money"));
vi.mock("@/lib/payroll-preparation", async () => import("../../../lib/payroll-preparation"));

beforeEach(() => vi.stubGlobal("React", React));
afterEach(() => vi.unstubAllGlobals());

it("renders generation and download actions in the corresponding payslip rows", () => {
  const fresh: Employee = {
    id: "new-employee", first_name: "Amine", last_name: "Test", position: "Comptable", department: "Finance",
    hired_on: "2026-01-01", ended_on: null, revision: 1,
  };
  const archived: Employee = { ...fresh, id: "archived-employee", first_name: "Nadia" };
  const missingCnss: Employee = { ...fresh, id: "missing-cnss", first_name: "Salma" };
  const today = "2026-12-03";
  const markup = renderToStaticMarkup(<PayslipRegister
    data={{ employees: [fresh, archived, missingCnss], absences: [],
      employment: [{ employee_id: fresh.id, has_cnss: true, cnss_number: null, versions: [] }], payslips: [{
      id: "archived-slip", employee_id: archived.id, version: 1, archived_at: today, correction_reason: null,
    }] }}
    month={hrMonth("2026-12", today)} today={today} available writable
  />);

  const rows = Array.from(markup.matchAll(/<tr(?:\s[^>]*)?>[\s\S]*?<\/tr>/g), ([row]) => row);
  const freshRow = rows.find(row => row.includes("Amine Test"));
  const archivedRow = rows.find(row => row.includes("Nadia Test"));
  const missingCnssRow = rows.find(row => row.includes("Salma Test"));
  expect(freshRow).toContain(">Générer le PDF<");
  expect(freshRow).toContain(">Ouvrir la fiche<");
  expect(freshRow).not.toContain('aria-disabled="true"');
  expect(archivedRow).toContain('href="/api/paie/bulletins/archived-slip"');
  expect(archivedRow).toContain(">Historique<");
  expect(missingCnssRow).toContain('href="/paie?tab=equipe&amp;employee=missing-cnss&amp;month=2026-12&amp;edit=cnss"');
  expect(missingCnssRow).toContain(">Renseigner le numéro CNSS<");
  expect(missingCnssRow).toContain('aria-disabled="true"');
});
