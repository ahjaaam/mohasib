"use client";

import { useState } from "react";
import { FcGoogle } from "react-icons/fc";
import { createClient } from "@/lib/supabase/client";
import { socialCallbackPath, type SocialProvider } from "@/lib/social-auth";

export default function SocialAuthButtons({ userType, accountMode, selectedPackage, billing, disabled = false, showEmailDivider = true }: {
  userType?: string;
  accountMode?: string;
  selectedPackage?: string;
  billing?: string;
  disabled?: boolean;
  showEmailDivider?: boolean;
}) {
  const [pending, setPending] = useState<SocialProvider | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signIn(provider: SocialProvider) {
    setPending(provider);
    setError(null);
    try {
      const { error } = await createClient().auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}${socialCallbackPath(userType, accountMode, selectedPackage, billing)}`,
          ...(provider === "azure" ? { scopes: "email", queryParams: { prompt: "select_account" } } : {}),
        },
      });
      if (error) throw error;
    } catch {
      setError("Connexion indisponible. Réessayez ou utilisez votre adresse e-mail.");
      setPending(null);
    }
  }

  return <div className="mb-5">
    <div className="grid gap-2">
      <button type="button" disabled={disabled || pending !== null} onClick={() => signIn("google")}
        className="flex w-full items-center justify-center gap-3 rounded-lg border border-black/15 bg-white px-3 py-2.5 text-sm font-medium text-[#1A1A2E] hover:bg-gray-50 disabled:opacity-60">
        <FcGoogle size={19} aria-hidden="true" />
        {pending === "google" ? "Redirection vers Google…" : "Continuer avec Google"}
      </button>
      <button type="button" disabled={disabled || pending !== null} onClick={() => signIn("azure")}
        className="flex w-full items-center justify-center gap-3 rounded-lg border border-black/15 bg-white px-3 py-2.5 text-sm font-medium text-[#1A1A2E] hover:bg-gray-50 disabled:opacity-60">
        <svg width="18" height="18" viewBox="0 0 21 21" aria-hidden="true"><path fill="#f25022" d="M1 1h9v9H1z" /><path fill="#7fba00" d="M11 1h9v9h-9z" /><path fill="#00a4ef" d="M1 11h9v9H1z" /><path fill="#ffb900" d="M11 11h9v9h-9z" /></svg>
        {pending === "azure" ? "Redirection vers Microsoft…" : "Continuer avec Microsoft"}
      </button>
    </div>
    {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
    {showEmailDivider && <div className="my-5 flex items-center gap-3 text-xs text-gray-400"><span className="h-px flex-1 bg-black/10" />ou par e-mail<span className="h-px flex-1 bg-black/10" /></div>}
  </div>;
}
