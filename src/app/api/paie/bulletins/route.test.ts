import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { beforeEach, expect, it, vi } from "vitest";

const { access, readEmployeeFile, revalidate, upload, remove, rpc, download, from, companyQuery } = vi.hoisted(() => ({
  access: vi.fn(), readEmployeeFile: vi.fn(), revalidate: vi.fn(), upload: vi.fn(), remove: vi.fn(), rpc: vi.fn(), download: vi.fn(),
  from: vi.fn(), companyQuery: { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn() },
}));
vi.mock("@/lib/workspace-hr.server", () => ({ getWorkspaceHrAccess: access, readEmployeeFile }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));

import { POST } from "./route";
import { POST as generate } from "./generate/route";
import { GET } from "./[id]/route";

const origin = "http://workspace.local";
const employee = "20000000-0000-4000-8000-000000000001";
const slip = "20000000-0000-4000-8000-000000000002";

function request(file: File, from = origin) {
  const body = new FormData();
  body.set("employee", employee);
  body.set("month", "2026-11");
  body.set("file", file);
  return new Request(`${origin}/api/paie/bulletins`, { method: "POST", headers: { Origin: from }, body });
}

async function pdf() {
  const doc = await PDFDocument.create();
  doc.addPage();
  return await doc.save() as Uint8Array<ArrayBuffer>;
}

beforeEach(() => {
  vi.resetAllMocks();
  access.mockResolvedValue({ actor: "owner", company: "company", writable: true,
    db: { from, rpc, storage: { from: () => ({ upload, remove, download }) } } });
  from.mockReturnValue(companyQuery);
  companyQuery.select.mockReturnValue(companyQuery);
  companyQuery.eq.mockReturnValue(companyQuery);
  upload.mockResolvedValue({ error: null });
  remove.mockResolvedValue({ error: null });
});

const filingAmounts = {
  baseCentimes: 500_000, normalHoursHundredths: 19_100, paidDaysHundredths: 2_600,
  overtime: [], earnings: [], benefits: [], deductions: [{ label: "CNSS", amountCentimes: 22_400 }],
  confirmedGrossCentimes: 500_000, confirmedNetCentimes: 477_600, issuedOn: "2025-11-30",
};

function generationRequest(overrides: Record<string, unknown> = {}) {
  const payload = { employee, month: "2025-11", previous: null, reason: "", position: "Assistante comptable",
    amounts: filingAmounts, ...overrides };
  return new Request(`${origin}/api/paie/bulletins/generate`, {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
}

function stubIdentities() {
  readEmployeeFile.mockResolvedValue({ error: null, file: { employee: {
    id: employee, first_name: "Samira", last_name: "El Amrani", hired_on: "2025-03-01", ended_on: null,
  }, cnssNumber: "123456789", versions: [] } });
  companyQuery.maybeSingle.mockResolvedValue({ error: null, data: {
    raison_sociale: "Société Exemple", address: "10 rue des Fleurs", city: "Rabat", postal_code: "10000", cnss: "9876543",
  } });
}

it("generates a private, downloadable PDF from confirmed amounts with scoped identities", async () => {
  stubIdentities();
  rpc.mockImplementation(async (name, args) => ({ data: name === "archive_workspace_payslip" ? args.p_id : null, error: null }));

  const result = await generate(generationRequest());
  expect(result.status).toBe(201);
  const { id } = await result.json();
  expect(readEmployeeFile).toHaveBeenCalledWith(expect.objectContaining({ company: "company", actor: "owner" }), employee);
  expect(companyQuery.eq.mock.calls).toEqual([["id", "company"], ["user_id", "owner"]]);
  const [path, bytes] = upload.mock.calls[0];
  expect(path).toBe(`company/${id}.pdf`);
  expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  expect(rpc).toHaveBeenCalledWith("archive_workspace_payslip", expect.objectContaining({
    p_employee: employee, p_month: "2025-11-01", p_id: id, p_sha256: sha256,
  }));
  rpc.mockResolvedValueOnce({ data: { month: "2025-11-01", version: 1, sha256 }, error: null });
  download.mockResolvedValueOnce({ data: new Blob([bytes]), error: null });
  const downloaded = await GET(new Request(`${origin}/api/paie/bulletins/${id}`), { params: Promise.resolve({ id }) });
  expect(downloaded.status).toBe(200);
  expect(downloaded.headers.get("Cache-Control")).toBe("private, no-store");
  expect(new Uint8Array(await downloaded.arrayBuffer())).toEqual(bytes);
});

it("fails before filing when net does not reconcile, the employee is unavailable, or CNSS details are missing", async () => {
  const mismatch = await generate(generationRequest({ amounts: { ...filingAmounts, confirmedNetCentimes: 477_601 } }));
  expect(mismatch.status).toBe(422);
  expect((await mismatch.json()).error).toContain("net à payer confirmé");
  expect(readEmployeeFile).not.toHaveBeenCalled();

  stubIdentities();
  readEmployeeFile.mockResolvedValueOnce({ file: null, error: null });
  expect((await generate(generationRequest())).status).toBe(404);

  companyQuery.maybeSingle.mockResolvedValueOnce({ data: { raison_sociale: "Exemple", address: "10 rue des Fleurs" } });
  expect((await generate(generationRequest())).status).toBe(422);
  expect(upload).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it("rejects invalid origins and malformed documents before storage", async () => {
  const notPdf = new File(["%PDF-not a document"], "bulletin.pdf", { type: "application/pdf" });
  expect((await POST(request(notPdf, "https://elsewhere.test"))).status).toBe(403);
  expect((await POST(request(notPdf))).status).toBe(400);
  expect(upload).not.toHaveBeenCalled();
});

it("stores an archived PDF for the selected month and cleans confirmed duplicate staging", async () => {
  const bytes = await pdf();
  const file = new File([bytes], "bulletin.pdf", { type: "application/pdf" });
  rpc.mockResolvedValueOnce({ data: slip, error: null });
  const response = await POST(request(file));
  expect(response.status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("archive_workspace_payslip", expect.objectContaining({
    p_company: "company", p_employee: employee, p_month: "2026-11-01", p_sha256: createHash("sha256").update(bytes).digest("hex"),
  }));
  expect(remove).toHaveBeenCalledWith([upload.mock.calls[0][0]]);
});

it("returns only an audited private attachment with the expected fingerprint", async () => {
  const req = new Request(`${origin}/api/paie/bulletins/${slip}`);
  const params = Promise.resolve({ id: slip });
  rpc.mockResolvedValueOnce({ data: null, error: null });
  expect((await GET(req, { params })).status).toBe(404);
  expect(download).not.toHaveBeenCalled();

  const bytes = await pdf();
  const record = { month: "2026-11-01", version: 2, sha256: createHash("sha256").update(bytes).digest("hex") };
  rpc.mockResolvedValue({ data: record, error: null });
  download.mockResolvedValueOnce({ data: new Blob(["changed"]), error: null });
  expect((await GET(req, { params })).status).toBe(502);

  download.mockResolvedValueOnce({ data: new Blob([bytes]), error: null });
  const result = await GET(req, { params });
  expect(result.status).toBe(200);
  expect(result.headers.get("Cache-Control")).toBe("private, no-store");
  expect(result.headers.get("Content-Disposition")).toBe('attachment; filename="bulletin-2026-11-v2.pdf"');
  expect(new Uint8Array(await result.arrayBuffer())).toEqual(bytes);
});
