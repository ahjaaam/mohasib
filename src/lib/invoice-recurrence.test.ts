import { describe, expect, it } from "vitest";
import { nextMonthlyBillingDate } from "./invoice-recurrence";

describe("monthly invoice schedule preview", () => {
  it("chooses the next eligible date and clamps short months", () => {
    expect(nextMonthlyBillingDate("2027-01-28", 31)).toBe("2027-01-31");
    expect(nextMonthlyBillingDate("2027-01-31", 31)).toBe("2027-02-28");
    expect(nextMonthlyBillingDate("2028-01-31", 31)).toBe("2028-02-29");
    expect(nextMonthlyBillingDate("2027-12-31", 1)).toBe("2028-01-01");
  });

  it("previews the following month when changing a schedule that already ran", () => {
    expect(nextMonthlyBillingDate("2027-03-04", 10, "2027-03-01")).toBe("2027-04-10");
    expect(nextMonthlyBillingDate("2027-03-04", 10, "2027-02-28")).toBe("2027-03-10");
  });
});
