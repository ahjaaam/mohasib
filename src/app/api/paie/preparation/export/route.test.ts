import { beforeEach, expect, it, vi } from "vitest";
import type { HrSnapshot } from "../../../../../lib/workspace-hr";

const { access, read } = vi.hoisted(() => ({ access: vi.fn(), read: vi.fn() }));
vi.mock("@/lib/workspace-hr.server", () => ({ getWorkspaceHrAccess: access, readPayrollPreparation: read }));

import { GET } from "./route";

const ownerScope = { company: "company", actor: "owner" };
const url = "http://workspace.local/api/paie/preparation/export?mois=2026-11";

beforeEach(() => {
  vi.resetAllMocks();
  access.mockResolvedValue(ownerScope);
});

it("refuses unauthorised downloads and invalid months without reading payroll data", async () => {
  access.mockResolvedValueOnce(null);
  expect((await GET(new Request(url))).status).toBe(403);
  expect((await GET(new Request(url.replace("2026-11", "2026-13")))).status).toBe(400);
  expect(read).not.toHaveBeenCalled();
});

it("exports an audited private file with exact amounts, absence ranges and missing inputs", async () => {
  const employee = {
    id: "one", first_name: "=FORMULE()", last_name: "Test", position: "Ventes", department: "",
    hired_on: "2026-10-15", ended_on: null, revision: 1,
  };
  const snapshot: HrSnapshot = {
    employees: [employee, { ...employee, id: "two", first_name: "Sans saisie" },
      { ...employee, id: "three", first_name: "Hors période", hired_on: "2026-12-01" }],
    absences: [{ id: "absence", employee_id: "one", kind: "unpaid", starts_on: "2026-11-28", ends_on: "2026-12-02" }],
    inputs: [{
      employee_id: "one", revision: 1, base_centimes: 368099, bonus_centimes: 0, commission_centimes: 0, advance_centimes: 0,
      regular_hours: 15250, day_overtime: 0, night_overtime: 0, rest_overtime: 0, holiday_overtime: 0,
    }],
  };
  read.mockResolvedValue({ snapshot, error: null });
  const response = await GET(new Request(url));
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.get("Content-Disposition")).toContain("preparation-paie-2026-11.csv");
  expect(read).toHaveBeenCalledWith(ownerScope, "2026-11-01", true);
  const csv = await response.text();
  expect(csv).toContain(`"'=FORMULE()"`);
  expect(csv).toContain('"152,50"');
  expect(csv).toContain('"3680,99"');
  expect(csv).toContain('"Congé sans solde : 2026-11-28 au 2026-12-02"');
  expect(csv).toMatch(/Sans saisie.*À saisir.*;"";/);
  expect(csv).not.toContain("Hors période");
});

it("only uses a contract automatically when it covers the full month", async () => {
  const employee = { id: "one", first_name: "Salma", last_name: "Test", position: "Ventes", department: "",
    hired_on: "2026-10-01", ended_on: null, revision: 1 };
  const version = { id: "contract-1", effective_on: "2026-10-01", contract_end_on: null, position: "Ventes",
    department: "Casablanca", cost_center: "CASA", gross_monthly_centimes: 510087 };
  const employment = { employee_id: employee.id, has_cnss: true, cnss_number: "00001234", versions: [version] };
  const input = { employee_id: employee.id, revision: 1, base_centimes: null, bonus_centimes: 0, commission_centimes: 0,
    advance_centimes: 0, regular_hours: 15000, day_overtime: 0, night_overtime: 0, rest_overtime: 0, holiday_overtime: 0 };
  const snapshot: HrSnapshot = { employees: [employee], absences: [], inputs: [input], employment: [employment] };
  read.mockResolvedValueOnce({ snapshot, error: null });
  const single = await (await GET(new Request(url))).text();
  expect(single).toContain('"5100,87";"0,00";"0,00";"0,00";"Base contractuelle";"contract-1"');
  expect(single).toContain('"CASA";"00001234"');

  read.mockResolvedValueOnce({ snapshot: { ...snapshot, employment: [{ ...employment, versions: [version, {
    ...version, id: "contract-2", effective_on: "2026-11-12", gross_monthly_centimes: 600000,
  }] }] }, error: null });
  const split = await (await GET(new Request(url))).text();
  expect(split).not.toContain("5100,87");
  expect(split).not.toContain("6000,00");
  expect(split).toContain("Base à renseigner");

  read.mockResolvedValueOnce({ snapshot: { ...snapshot, employees: [{ ...employee, ended_on: "2026-11-21" }] }, error: null });
  const exit = await (await GET(new Request(url))).text();
  expect(exit).not.toContain("5100,87");
  expect(exit).toContain("Base à renseigner");
});
