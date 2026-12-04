import { describe, expect, it } from "vitest";
import { projectBilling } from "./project-billing";
import { projectFinances, projectForecast, type ProjectEntry, type ProjectInvoice } from "./projects";

function entry(overrides: Partial<ProjectEntry>): ProjectEntry {
  return { id: "work", title: "Travail", kind: "task", hours: null, entry_date: null, cost: 0, billable_value: 0, completed: false, approved_for_billing: false, assignee_id: null, estimated_hours: null, is_blocked: false, ...overrides };
}

function invoice(overrides: Partial<ProjectInvoice>): ProjectInvoice {
  return { id: "invoice", invoice_number: "FAC-01", invoice_type: "facture", status: "sent", devis_status: null,
    currency: "MAD", client_id: null, linked_invoice_id: null, subtotal: 0, discount_amount: null, project_billing_project_id: null, ...overrides };
}

describe("projectFinances", () => {
  it("uses billable completed work and issued revenue net of discounts and credits", () => {
    const result = projectFinances([
      entry({ kind: "time", hours: 2.25, cost: 90, billable_value: 250.1 }),
      entry({ kind: "expense", cost: 50, billable_value: 75.2 }),
      entry({ completed: true, cost: 20, billable_value: 100 }),
      entry({ completed: false, cost: 10, billable_value: 80 }),
    ], [
      invoice({ subtotal: 300.3, discount_amount: 20 }),
      invoice({ status: "draft", subtotal: 45 }),
      invoice({ status: "cancelled", subtotal: 500 }),
      invoice({ invoice_type: "avoir_client", status: "paid", subtotal: 30 }),
      invoice({ currency: "EUR", subtotal: 500 }),
    ]);

    expect(result).toMatchObject({
      timeValue: 250.1, taskValue: 180, expenseValue: 75.2, billable: 425.3, toInvoice: 175,
      hours: 2.25, cost: 170, draft: 45, invoiced: 250.3, profit: 80.3, foreignCurrency: true,
    });
    expect(result.margin).toBeCloseTo(80.3 / 250.3);
  });

  it("floors the remaining amount at zero and only computes margin on positive net revenue", () => {
    expect(projectFinances([], [invoice({ subtotal: 10 })]).toInvoice).toBe(0);
    expect(projectFinances([entry({ cost: 10 })], [])).toMatchObject({ profit: -10, margin: null });
  });
});

describe("projectForecast", () => {
  it("requires both estimates and includes entered and remaining costs", () => {
    expect(projectForecast(1000, null, 125)).toBeNull();
    expect(projectForecast(1000, 275, 125)).toEqual({ cost: 400, profit: 600, margin: 0.6 });
  });
});

describe("projectBilling", () => {
  it("separates draft reservations and issued work, and preserves source allocations when an invoice is credited", () => {
    const time = entry({ id: "time", kind: "time", hours: 2, approved_for_billing: true, billable_value: 100 });
    const pending = entry({ id: "pending", completed: true, billable_value: 50 });
    const draft = invoice({ id: "draft", status: "draft", project_billing_project_id: "project" });
    const issued = invoice({ id: "issued", project_billing_project_id: "project" });
    const credit = invoice({ id: "credit", invoice_type: "avoir_client", linked_invoice_id: "issued" });

    const billing = projectBilling("time_and_materials", [time, pending], [draft, issued, credit], [
      { entry_id: "time", invoice_id: "draft", amount: 25.5 },
      { entry_id: "time", invoice_id: "issued", amount: 10 },
    ]);

    expect(billing.available).toBe(64.5);
    expect(billing.rows[0]).toMatchObject({ reserved: 25.5, issued: 10, available: 64.5 });
    expect(billing.rows[0].linked[1].credits).toEqual([{ id: "credit", number: credit.invoice_number }]);
    expect(billing.rows[1].available).toBe(0);
  });

  it("only offers achieved milestones for fixed fees and protects projects with historical invoices", () => {
    const task = entry({ id: "task", completed: true, billable_value: 100, approved_for_billing: true });
    const milestone = entry({ id: "milestone", kind: "milestone", completed: true, billable_value: 150, approved_for_billing: true });
    expect(projectBilling("fixed_fee", [task, milestone], [], []).available).toBe(150);
    expect(projectBilling("fixed_fee", [milestone], [invoice({ subtotal: 30 })], [])).toMatchObject({ available: 0, manualInvoices: true });
  });
});
