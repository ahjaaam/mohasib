import { z } from "zod";

export const ONBOARDING_STEPS = ["Présentez-vous", "Votre formule", "Votre activité"] as const;
export const ONBOARDING_IDLE_MS = 30 * 60_000;
export const onboardingProgressSchema = z.object({
  id: z.uuid(), token: z.uuid(), revision: z.number().int().min(1).max(2_147_483_647),
  step: z.number().int().min(1).max(3),
  completed: z.boolean().default(false),
  full_name: z.string().trim().max(200),
  email: z.email().max(254).transform(value => value.toLowerCase()),
  phone: z.string().trim().max(40),
  company: z.string().trim().max(200).default(""),
  requested_package: z.enum(["free", "essentiel", "business", "custom"]).nullable(),
  billing_period: z.enum(["monthly", "yearly"]),
  role: z.string().trim().max(200).default(""),
  organization_size: z.string().trim().max(50).default(""),
  monthly_volume: z.string().trim().max(50).default(""),
  needs: z.array(z.string().trim().max(100)).max(20).default([]),
  other_need: z.string().trim().max(1000).default(""),
});
