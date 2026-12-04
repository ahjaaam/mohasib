"use client";

import Image from "next/image";
import { ChartNoAxesColumnIncreasing, FilePlus2, ReceiptText } from "lucide-react";
import { SOLUTION_ARTWORK } from "@/lib/solution-artwork";
import styles from "./DashboardQuickActions.module.css";

export const QUICK_PROMPTS = [
  {
    label: "Créer une facture",
    icon: FilePlus2,
    description: "Préparez une facture pour un client.",
    artwork: SOLUTION_ARTWORK["/solutions/facturation"],
    prompt: "Aide-moi à créer une nouvelle facture pour un client.",
  },
  {
    label: "Analyser mon activité",
    icon: ChartNoAxesColumnIncreasing,
    description: "Résumez vos chiffres et les points à surveiller.",
    artwork: SOLUTION_ARTWORK["/solutions/rapports-analyses"],
    prompt: "Analyse mon activité récente et résume les points importants, les anomalies et les actions prioritaires.",
  },
  {
    label: "Vérifier les impayés",
    icon: ReceiptText,
    description: "Identifiez les factures à relancer.",
    artwork: SOLUTION_ARTWORK["/solutions/paiements-echeances"],
    prompt: "Analyse mes factures impayées et indique-moi lesquelles je dois relancer en priorité.",
  },
];

export function fillAssistantPrompt(prompt: string, inputId?: string) {
  document.dispatchEvent(new CustomEvent("mohasib:fill-dashboard-assistant", { detail: { prompt, inputId } }));
}

export default function DashboardQuickActions() {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label="Actions rapides">
      {QUICK_PROMPTS.map(({ label, description, artwork, prompt }) => (
        <button
          key={label}
          type="button"
          onClick={() => fillAssistantPrompt(prompt)}
          className={`${styles.action} flex min-h-24 items-start gap-2.5 p-3 text-left`}
        >
          <Image src={artwork} width={38} height={32} alt="" className="shrink-0 object-contain" />
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold leading-5 text-[color:var(--theme-text,#161616)]">{label}</span>
            <span className="mt-1 block text-[12px] leading-4 text-[color:var(--theme-muted,#5F5F5B)]">{description}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
