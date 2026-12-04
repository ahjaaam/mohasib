import { z } from "zod";
import { ANNUAL_DISCOUNT_RATE, SIGNUP_PLANS, PACKAGE_LIMITS, type SignupPackage } from "./signup-plans";
import { calculatePricing, normalizePricingConfiguration, pricingEntitlements } from "./pricing";

const limitsSchema = z.object({
  ocr: z.number().int().min(-1).max(1_000_000), users: z.number().int().min(1).max(100_000),
  dossiers: z.number().int().min(-1).max(100_000), storage: z.number().int().min(-1).max(100_000),
  bank: z.boolean(), exports: z.boolean(), avoirs: z.boolean(),
});
export const packageQuoteSchema = z.object({
  version: z.literal(2), packageId: z.enum(["free", "essentiel", "business", "custom"]),
  monthly: z.number().min(0).max(10_000_000), annual: z.number().min(0).max(120_000_000),
  limits: limitsSchema, reason: z.string().trim().min(1).max(1000),
});
export type PackageQuote = z.infer<typeof packageQuoteSchema>;
export function newPackageQuote(packageId: SignupPackage): PackageQuote {
  const monthly = SIGNUP_PLANS.find(plan => plan.id === packageId)?.price ?? 0;
  return { version: 2, packageId, monthly, annual: Math.round(monthly * 12 * (1 - ANNUAL_DISCOUNT_RATE) * 100) / 100,
    limits: { ...PACKAGE_LIMITS[packageId] }, reason: packageId === "custom" ? "Offre négociée" : "Catalogue Mohasib" };
}
// Standard prices and entitlements always come from the same catalogue as signup.
export function parsePackageQuote(input: unknown): PackageQuote | null {
  const parsed = packageQuoteSchema.safeParse(input);
  if (!parsed.success) return null;
  return parsed.data.packageId === "custom" ? parsed.data : newPackageQuote(parsed.data.packageId);
}
export function resolveAccountQuote(input: unknown) {
  const current = parsePackageQuote(input);
  if (current) return { ...current, plan: current.packageId, configuration: current, legacy: false };
  const legacy = normalizePricingConfiguration(input);
  if (!legacy) return null;
  const price = calculatePricing(legacy);
  const limits = pricingEntitlements(legacy);
  return { monthly: price.monthlyTotal, annual: price.annualTotal, plan: legacy.audience, configuration: legacy, legacy: true,
    limits: { ocr: limits.ocrLimit, users: limits.usersLimit, dossiers: limits.dossiersLimit, storage: -1, bank: true, exports: true, avoirs: true } };
}
export function packageLabel(id: string | null | undefined) {
  return SIGNUP_PLANS.find(plan => plan.id === id)?.name ?? (id === "custom" ? "Sur mesure" : id || "Non choisie");
}
