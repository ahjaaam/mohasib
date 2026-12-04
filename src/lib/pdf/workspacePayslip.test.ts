import { PDFDocument } from "pdf-lib";
import { PDFParse } from "pdf-parse";
import { expect, test } from "vitest";
import { renderWorkspacePayslip, WorkspacePayslipTextError, workspacePayslipAmountsSchema } from "./workspacePayslip";

const amounts = {
  baseCentimes: 680_000,
  normalHoursHundredths: 16_025,
  paidDaysHundredths: 2200,
  overtime: [{ hoursHundredths: 450, premiumBps: 2500, amountCentimes: 30_000 }],
  earnings: [{ label: "Prime d’ancienneté", amountCentimes: 40_000 }],
  benefits: [{ label: "Logement", amountCentimes: 50_000 }],
  deductions: [{ label: "CNSS", amountCentimes: 26_880 }, { label: "AMO", amountCentimes: 18_080 }],
  confirmedGrossCentimes: 800_000,
  confirmedNetCentimes: 705_040,
  issuedOn: "2026-11-30",
};

const employer = { name: "Société Atlas SARL", address: "12 avenue Mohammed V, Casablanca", cnss: "1000123" };
const employee = { name: "Salma Benjelloun", position: "Technicienne", cnss: "123456789", hiredOn: "2024-05-12" };

test("requires exact gross and net totals, with non-cash benefits included in gross only", () => {
  expect(workspacePayslipAmountsSchema.safeParse(amounts).success).toBe(true);
  const incorrect = workspacePayslipAmountsSchema.safeParse({ ...amounts, confirmedNetCentimes: 755_040, confirmedGrossCentimes: 799_999 });
  expect(incorrect.error?.issues.map(issue => issue.path.join("."))).toEqual(["confirmedGrossCentimes", "confirmedNetCentimes"]);
  expect(workspacePayslipAmountsSchema.safeParse({ ...amounts, baseCentimes: 680_000.01 }).success).toBe(false);
  expect(workspacePayslipAmountsSchema.safeParse({ ...amounts, issuedOn: "2026-02-30" }).success).toBe(false);
});

test("renders stable PDF bytes with identities, paid time, confirmed amounts and deductions", async () => {
  const input = { employer, employee, month: "2026-11", amounts };
  const bytes = await renderWorkspacePayslip(input);
  expect(bytes).toEqual(await renderWorkspacePayslip(input));
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  const parser = new PDFParse({ data: bytes });
  try {
    const text = (await parser.getText()).text;
    for (const value of ["Bulletin de paie", "novembre 2026", employer.name, employer.address, employer.cnss,
      employee.name, employee.position, employee.cnss, "12/05/2024", "30/11/2026", "22,00", "160,25", "164,75",
      "4,50 h, majoration 25,00 %", "Prime d’ancienneté", "Logement", "8.000,00 MAD", "AMO", "7.050,40 MAD"]) {
      expect(text).toContain(value);
    }
  } finally {
    await parser.destroy();
  }
});

test("continues long line items across pages without losing the last item", async () => {
  const entries = Array.from({ length: 20 }, (_, index) => ({ label: `Prime ${index + 1} détaillée ${"X".repeat(92)}`, amountCentimes: 100 }));
  const long = workspacePayslipAmountsSchema.parse({ ...amounts, earnings: entries, confirmedGrossCentimes: 762_000, confirmedNetCentimes: 667_040 });
  const bytes = await renderWorkspacePayslip({ employer, employee, month: "2026-11", amounts: long });
  const parser = new PDFParse({ data: bytes });
  try {
    const contents = await parser.getText();
    expect(contents.pages.length).toBeGreaterThan(1);
    expect(contents.text).toContain("Prime 20 détaillée");
    expect(contents.text).toContain("6.670,40 MAD");
  } finally {
    await parser.destroy();
  }
});

test("rejects an unsupported employee name without altering it", async () => {
  await expect(renderWorkspacePayslip({ employer, employee: { ...employee, name: "سلمى" }, month: "2026-11", amounts }))
    .rejects.toBeInstanceOf(WorkspacePayslipTextError);
});
