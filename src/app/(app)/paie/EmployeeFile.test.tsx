import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EmployeeFile as FileData } from "../../../lib/workspace-hr";
import EmployeeFile from "./EmployeeFile";

vi.mock("@/components/WorkspaceFormDrawer", async () => import("../../../components/WorkspaceFormDrawer"));
vi.mock("@/lib/payroll-preparation", async () => import("../../../lib/payroll-preparation"));
vi.mock("@/lib/routes", async () => import("../../../lib/routes"));
vi.mock("@/lib/utils", async () => import("../../../lib/utils"));
vi.mock("@/lib/workspace-hr", async () => import("../../../lib/workspace-hr"));
vi.mock("./actions", () => ({
  cancelAbsence: vi.fn(),
  recordAbsence: vi.fn(),
  saveEmployee: vi.fn(),
  saveEmployeeCnssNumber: vi.fn(),
  saveEmploymentVersion: vi.fn(),
}));

beforeEach(() => vi.stubGlobal("React", React));
afterEach(() => vi.unstubAllGlobals());

const file: FileData = {
  employee: {
    id: "e5e0e3a9-bec5-4e1e-a577-79363257078c", first_name: "Salma", last_name: "Amrani",
    position: "Comptable", department: "Finance", hired_on: "2026-01-01", ended_on: null, revision: 1,
  },
  cnssNumber: null,
  versions: [],
};
const today = "2026-12-03";

it("gives a workspace owner direct actions to edit the employee and enter a missing CNSS number", () => {
  const markup = renderToStaticMarkup(<EmployeeFile file={file} today={today} writable />);

  expect(markup).toContain("Salma Amrani");
  expect(markup).toContain("Modifier la fiche");
  expect(markup).toContain("Renseigner le numéro CNSS");
  expect(markup).toContain("Ajouter un contrat");
});

it("retains the selected payroll month as the return destination", () => {
  const markup = renderToStaticMarkup(<EmployeeFile file={file} today={today} writable
    returnHref="/paie?tab=bulletins&month=2026-11" />);

  expect(markup).toContain('href="/paie?tab=bulletins&amp;month=2026-11"');
  expect(markup).toContain("Retour aux bulletins");
});

it("explains read-only access and displays a saved CNSS number without edit controls", () => {
  const markup = renderToStaticMarkup(<EmployeeFile file={{ ...file, cnssNumber: "00001234" }} today={today} writable={false} />);

  expect(markup).toContain("00001234");
  expect(markup).toContain("Fiche en consultation seule");
  expect(markup).toContain("Votre abonnement a expiré.");
  expect(markup).not.toContain("Modifier la fiche");
  expect(markup).not.toContain("Modifier le numéro CNSS");
  expect(markup).not.toContain("Ajouter un contrat");
});
