import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import DashboardSummaryCard from "./DashboardSummaryCard";

vi.mock("@/lib/routes", async () => import("../../../lib/routes"));

beforeEach(() => vi.stubGlobal("React", React));
afterEach(() => vi.unstubAllGlobals());

it("keeps every unresolved category visible alongside upcoming deadlines", () => {
  const amount = [{ currency: "MAD", cents: 10_000, count: 1 }];
  const html = renderToStaticMarkup(React.createElement(DashboardSummaryCard, {
    overdueCustomers: amount,
    overdueSuppliers: amount,
    pendingPurchases: amount,
    bankReviews: 3,
    hasCustomerWarnings: true,
    upcomingCustomers: amount,
    upcomingSuppliers: [],
    upcomingGap: null,
  }));

  expect(html).toContain("Relancez ces clients");
  expect(html).toContain("Vérifiez les règlements à programmer");
  expect(html).toContain("Une facture fournisseur reste à valider");
  expect(html).toContain("3 mouvements bancaires restent à vérifier");
  expect(html).toContain("Des règlements ou avoirs clients nécessitent une vérification");
  expect(html).toContain("dans les 7 prochains jours");
  expect(html).not.toContain("Ce mois-ci");
});
