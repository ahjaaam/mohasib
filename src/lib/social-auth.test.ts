import { describe, expect, it } from "vitest";
import { needsSocialOnboarding, safeAuthNext, socialCallbackPath } from "./social-auth";

describe("social authentication routing", () => {
  it("collects a new Google or Microsoft user's business profile", () => {
    for (const provider of ["google", "azure"]) {
      expect(needsSocialOnboarding({ app_metadata: { provider, providers: [provider] }, user_metadata: { full_name: "Sam" } })).toBe(true);
    }
  });
  it("keeps existing password accounts and completed or invited accounts out of onboarding", () => {
    expect(needsSocialOnboarding({ app_metadata: { provider: "email" }, user_metadata: {} })).toBe(false);
    for (const user_metadata of [{ phone: "+212600000000", user_type: "fiduciaire" }, { invited_member: true }, { invitation_token: "invite" }]) {
      expect(needsSocialOnboarding({ app_metadata: { providers: ["email", "google"] }, user_metadata })).toBe(false);
    }
    expect(needsSocialOnboarding({ app_metadata: { providers: ["azure"], social_signup_complete: true }, user_metadata: {} })).toBe(false);
  });
  it("preserves signup choices across the OAuth round trip", () => {
    expect(socialCallbackPath("fiduciaire", "full")).toBe("/auth/callback?user_type=fiduciaire&mode=full");
    expect(socialCallbackPath("entrepreneur", "invoicing")).toContain("mode=invoicing");
  });
  it("carries the selected package and billing period through OAuth", () => {
    expect(socialCallbackPath("entrepreneur", "full", "business", "yearly")).toBe("/auth/callback?user_type=entrepreneur&mode=full&plan=business&billing=yearly");
    expect(socialCallbackPath("entrepreneur", "full", "invalid", "invalid")).not.toContain("plan=");
  });
  it("rejects external or browser-normalized external redirects", () => {
    for (const value of [null, "https://evil.test", "//evil.test", "/\\evil.test", "/\n/evil.test"]) {
      expect(safeAuthNext(value)).toBe("/factures");
    }
    expect(safeAuthNext("/factures?mode=devis")).toBe("/factures?mode=devis");
  });
});
