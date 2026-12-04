import { signupPackage } from "./signup-plans";
import type { User } from "@supabase/supabase-js";

export type SocialProvider = "google" | "azure";

export function needsSocialOnboarding(user: Pick<User, "app_metadata" | "user_metadata">) {
  const providers: string[] = user.app_metadata.providers ?? [user.app_metadata.provider];
  return providers.some(provider => provider === "google" || provider === "azure")
    && !user.app_metadata.social_signup_complete
    && !user.user_metadata.invited_member
    && !user.user_metadata.invitation_token
    && !(user.user_metadata.phone && user.user_metadata.user_type);
}

export function safeAuthNext(value: string | null) {
  // Only allow paths on this origin, including after browser URL normalization.
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\x00-\x20]/.test(value)) return "/factures";
  return value;
}

export function socialCallbackPath(userType = "entrepreneur", accountMode = "full", selectedPackage?: string, billing?: string) {
  const params = new URLSearchParams({
    user_type: userType === "fiduciaire" ? "fiduciaire" : "entrepreneur",
    mode: accountMode === "invoicing" ? "invoicing" : "full",
  });
  const chosen = signupPackage(selectedPackage ?? null);
  if (chosen) params.set("plan", chosen);
  if (billing === "monthly" || billing === "yearly") params.set("billing", billing);
  return `/auth/callback?${params}`;
}
