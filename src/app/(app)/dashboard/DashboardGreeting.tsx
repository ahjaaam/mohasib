"use client";

import { useEffect, useState } from "react";
import { fillAssistantPrompt, QUICK_PROMPTS } from "./DashboardQuickActions";

export default function DashboardGreeting({ editorial = false, alignStart = false, showSuggestions = true }: { firstName?: string; editorial?: boolean; alignStart?: boolean; showSuggestions?: boolean }) {
  const [localDate, setLocalDate] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const now = new Date();

      const date = now.toLocaleDateString("fr-MA", {
        timeZone: "Africa/Casablanca",
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
      setLocalDate(date.charAt(0).toUpperCase() + date.slice(1));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  if (editorial) {
    return (
      <div className={alignStart ? "text-left" : "pt-8 text-center"}>
        <p className="mt-1 min-h-4 text-xs text-[color:var(--theme-muted,var(--muted))]">{localDate}</p>
        {showSuggestions && <div className={`mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 ${alignStart ? "justify-start" : "justify-center"}`} aria-label="Suggestions rapides">
          {QUICK_PROMPTS.map(({ label, prompt }) => (
            <button
              key={label}
              type="button"
              onClick={() => fillAssistantPrompt(prompt)}
              className="text-[11.5px] font-medium text-[#5F5F5B] transition-colors hover:text-[#161616] hover:underline hover:underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold"
            >
              {label}
            </button>
          ))}
        </div>}
      </div>
    );
  }

  return (
    <div className="mb-7">
      <p aria-live="off" className="mt-0.5 min-h-[18px] text-[12.5px] text-[#6B7280]">{localDate}</p>
    </div>
  );
}
