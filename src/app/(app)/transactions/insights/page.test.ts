import { beforeEach, describe, expect, it, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect }));
import LegacyBankAnalysisPage from "./page";
import LegacyDossierBankAnalysisPage from "../../../comptable-pro/dossiers/[id]/transactions/insights/page";

beforeEach(() => vi.clearAllMocks());

describe("standalone bank analysis links", () => {
  it("redirects old bank analysis links with their filters", async () => {
    await LegacyBankAnalysisPage({ searchParams: Promise.resolve({ month: "11", year: "2026", currency: "MAD", account: "bank-1" }) });
    expect(redirect).toHaveBeenCalledWith("/analyse?month=11&year=2026&currency=MAD&account=bank-1");
  });

  it("redirects links without filters", async () => {
    await LegacyBankAnalysisPage({ searchParams: Promise.resolve({}) });
    expect(redirect).toHaveBeenCalledWith("/analyse");
  });

  it("preserves dossier scope and filters", async () => {
    await LegacyDossierBankAnalysisPage({ params: Promise.resolve({ id: "dossier-1" }), searchParams: Promise.resolve({ month: "11", year: "2026" }) });
    expect(redirect).toHaveBeenCalledWith("/comptable-pro/dossiers/dossier-1/analyse?month=11&year=2026");
  });
});
