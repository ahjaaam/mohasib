import { beforeEach, describe, expect, it, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect }));
import LegacyPaymentsPage from "./page";
import LegacyDossierPaymentsPage from "../../comptable-pro/dossiers/[id]/suivi-paiements/page";

beforeEach(() => vi.clearAllMocks());

describe("legacy payment links", () => {
  it.each([
    [undefined, "/recouvrement"],
    ["clients", "/recouvrement"],
    ["suppliers", "/a-payer"],
  ])("redirects the %s tab to its own page", async (tab, destination) => {
    await LegacyPaymentsPage({ searchParams: Promise.resolve({ tab }) });
    expect(redirect).toHaveBeenCalledWith(destination);
  });

  it.each([
    [undefined, "recouvrement"],
    ["suppliers", "a-payer"],
  ])("preserves dossier scope for the %s tab", async (tab, destination) => {
    await LegacyDossierPaymentsPage({ params: Promise.resolve({ id: "dossier-1" }), searchParams: Promise.resolve({ tab }) });
    expect(redirect).toHaveBeenCalledWith(`/comptable-pro/dossiers/dossier-1/${destination}`);
  });
});
