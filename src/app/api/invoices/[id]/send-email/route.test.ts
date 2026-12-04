import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  db: vi.fn(),
  connection: vi.fn(),
  createLink: vi.fn(),
  current: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.db }));
vi.mock("@/lib/account-owner", () => ({ resolveAccountOwnerId: async () => "owner" }));
vi.mock("@/lib/api-permissions", () => ({ authorizePermission: async () => ({}) }));
vi.mock("@/lib/api-plan", () => ({ requirePlanFeature: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: async () => ({ allowed: true }), getClientIp: vi.fn() }));
vi.mock("@/lib/request-meta", () => ({ getRequestMeta: () => ({}) }));
vi.mock("@/lib/pdf/document-label", async () => import("../../../../../lib/pdf/document-label"));
vi.mock("@/lib/audit", () => ({ createVersion: vi.fn(), getDiff: () => ({}), logAccountingEvent: vi.fn(), logAudit: vi.fn() }));
vi.mock("@/lib/pdf/generateInvoicePDF", () => ({ generateInvoicePDF: () => new ArrayBuffer(0) }));
vi.mock("@/lib/pdf/loadInvoiceLogo", () => ({ loadInvoiceLogo: vi.fn() }));
vi.mock("@/lib/manza.server", () => ({
  manzaScope: async () => ({}),
  activeManza: mocks.connection,
  createManzaInvoiceLink: mocks.createLink,
  getManzaInvoice: mocks.current,
}));
vi.mock("resend", () => ({
  Resend: class { emails = { send: mocks.send }; },
}));

const url = "https://pay.example.com/checkout?session=1&mode=invoice";
const invoice = {
  invoice_type: "facture", status: "sent", currency: "MAD", invoice_number: "F-2027-001",
  total: 100, clients: { name: "Client", email: "hello@example.com", billing_email: "billing@example.com" },
};

async function sendInvoice(payload?: { includeManzaLink: boolean | string }) {
  vi.stubEnv("RESEND_API_KEY", "test");
  try {
    const { POST } = await import("./route");
    return await POST(new NextRequest("https://app.example.com/api/invoices/invoice/send-email", {
      method: "POST",
      body: payload ? JSON.stringify(payload) : undefined,
    }), {
      params: Promise.resolve({ id: "invoice" }),
    });
  } finally {
    vi.unstubAllEnvs();
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  const query = (data: unknown) => ({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(),
    single: async () => ({ data }),
  });
  mocks.db.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
    from: (table: string) => query(table === "invoices" ? invoice : {}),
  });
  mocks.send.mockResolvedValue({ data: { id: "sent" } });
});

it("uses the billing address and includes a verified live link", async () => {
  mocks.connection.mockResolvedValue({ mode: "live" });
  mocks.current.mockResolvedValue({ mode: "live", remaining: 100, link: { id: "link", state: "active", url } });
  mocks.createLink.mockResolvedValue({ mode: "live", id: "link", state: "active", url });

  expect((await sendInvoice({ includeManzaLink: true })).status).toBe(200);
  expect(mocks.createLink).toHaveBeenCalledWith({}, "invoice", "live");
  expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
    to: "billing@example.com",
    html: expect.stringContaining("session=1&amp;mode=invoice"),
  }));
});

it.each([undefined, { includeManzaLink: false }, { includeManzaLink: "true" }])(
  "sends a standard invoice email without contacting Manza unless explicitly requested (%j)",
  async (payload) => {
    mocks.connection.mockResolvedValue({ mode: "live" });

    expect((await sendInvoice(payload)).status).toBe(200);
    expect(mocks.connection).not.toHaveBeenCalled();
    expect(mocks.createLink).not.toHaveBeenCalled();
    expect(mocks.send.mock.calls[0][0].html).not.toContain("Payer le solde en ligne");
  },
);

it("rejects a requested link on a sandbox account before sending", async () => {
  mocks.connection.mockResolvedValue({ mode: "sandbox" });

  expect((await sendInvoice({ includeManzaLink: true })).status).toBe(409);
  expect(mocks.createLink).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});

it("rejects a requested link when the balance changes before sending", async () => {
  mocks.connection.mockResolvedValue({ mode: "live" });
  mocks.current.mockResolvedValueOnce({ mode: "live", remaining: 100 })
    .mockResolvedValueOnce({ mode: "live", remaining: 50, link: { id: "link", state: "active", balance_changed: true } });
  mocks.createLink.mockResolvedValue({ mode: "live", id: "link", state: "active", url });

  expect((await sendInvoice({ includeManzaLink: true })).status).toBe(409);
  expect(mocks.send).not.toHaveBeenCalled();
});

it.each(["facture", "avoir_client"])("requires an issued %s before sending", async (invoiceType) => {
  mocks.db.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
    from: () => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: async () => ({ data: { ...invoice, invoice_type: invoiceType, status: "draft" } }),
    }),
  });

  expect((await sendInvoice()).status).toBe(409);
  expect(mocks.send).not.toHaveBeenCalled();
});
