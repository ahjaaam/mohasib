"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Loader2, Sparkles, Sprout, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { calculateAccountingStreak, type AccountingStreak as AccountingStreakValue } from "@/lib/accounting-streak";

type Props = {
  ownerId: string;
  dossierId?: string;
  compact?: boolean;
  className?: string;
};

const EMPTY_STREAK: AccountingStreakValue = {
  current: 0,
  previousBest: 0,
  activeThisWeek: false,
  daysLeftInWeek: 1,
};

function pluralWeeks(value: number) {
  return `${value} semaine${value === 1 ? "" : "s"}`;
}

export default function AccountingStreak({ ownerId, dossierId, compact = false, className = "" }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [streak, setStreak] = useState<AccountingStreakValue>(EMPTY_STREAK);

  const loadStreak = useCallback(async () => {
    setLoading(true);
    const db = createClient();
    const cutoff = new Date();
    cutoff.setUTCDate(cutoff.getUTCDate() - 400);

    try {
      let invoiceQuery = db.from("invoices").select("created_at").gte("created_at", cutoff.toISOString()).limit(2000);
      let receiptQuery = db.from("receipts").select("created_at").gte("created_at", cutoff.toISOString()).limit(2000);
      let transactionQuery = db.from("transactions").select("created_at").gte("created_at", cutoff.toISOString()).limit(2000);
      if (dossierId) {
        invoiceQuery = invoiceQuery.eq("dossier_id", dossierId);
        receiptQuery = receiptQuery.eq("dossier_id", dossierId);
        transactionQuery = transactionQuery.eq("dossier_id", dossierId);
      } else {
        invoiceQuery = invoiceQuery.eq("user_id", ownerId).is("dossier_id", null);
        receiptQuery = receiptQuery.eq("user_id", ownerId).is("dossier_id", null);
        transactionQuery = transactionQuery.eq("user_id", ownerId).is("dossier_id", null);
      }
      const [invoices, receipts, transactions] = await Promise.all([
        invoiceQuery,
        receiptQuery,
        transactionQuery,
      ]);
      const dates = [
        ...(invoices.data ?? []),
        ...(receipts.data ?? []),
        ...(transactions.data ?? []),
      ].map((item) => item.created_at);
      setStreak(calculateAccountingStreak(dates));
    } catch {
      setStreak(EMPTY_STREAK);
    } finally {
      setLoading(false);
    }
  }, [dossierId, ownerId]);

  useEffect(() => {
    void loadStreak();
  }, [loadStreak]);

  useEffect(() => {
    const refresh = () => void loadStreak();
    window.addEventListener("focus", refresh);
    document.addEventListener("mohasib:document-uploaded", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("mohasib:document-uploaded", refresh);
    };
  }, [loadStreak]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const title = streak.current === 0
    ? "Commencez une nouvelle série"
    : streak.activeThisWeek
      ? "Votre série continue"
      : "Continuez votre série";
  const status = streak.current === 0
    ? `Dernière série : ${pluralWeeks(streak.previousBest)}`
    : `${pluralWeeks(streak.current)} consécutive${streak.current === 1 ? "" : "s"}`;
  const description = streak.activeThisWeek
    ? "Votre activité comptable de la semaine est enregistrée. Revenez la semaine prochaine pour continuer."
    : `Créez une facture, importez une pièce ou ajoutez un mouvement dans les ${streak.daysLeftInWeek} prochain${streak.daysLeftInWeek === 1 ? "" : "s"} jour${streak.daysLeftInWeek === 1 ? "" : "s"}.`;

  return (
    <div ref={rootRef} className={`relative flex-shrink-0 ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={`${compact ? "h-6 w-6" : "h-9 w-9"} relative flex items-center justify-center text-[#6B6A65] transition-colors hover:text-gold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/45`}
        aria-label={`Série comptable : ${streak.current}`}
        aria-expanded={open}
        aria-controls="accounting-streak-card"
        title="Série comptable"
      >
        {!compact && (loading ? <Loader2 size={20} className="animate-spin" /> : <Sprout size={23} strokeWidth={1.8} />)}
        <span className={`${compact ? "inset-0" : "-bottom-0.5 -right-0.5"} absolute flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-[#F4F3EE] bg-white px-1 text-[10px] font-bold leading-none tabular-nums text-[#33332F] shadow-sm`}>
          {loading ? "·" : streak.current}
        </span>
      </button>

      {open && (
        <section
          id="accounting-streak-card"
          role="dialog"
          aria-label="Votre série comptable"
          className="fixed left-6 top-[82px] z-[70] w-[min(380px,calc(100vw-48px))] overflow-hidden rounded-[22px] border border-black/[0.12] bg-white shadow-[0_22px_60px_rgba(17,22,33,0.20)]"
        >
          <button type="button" onClick={() => setOpen(false)} className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white/70 text-[#6B6A65] backdrop-blur transition-colors hover:bg-white hover:text-[#171714]" aria-label="Fermer">
            <X size={15} />
          </button>

          <div className="relative mx-4 mt-4 h-[132px] overflow-hidden rounded-[16px] bg-[linear-gradient(135deg,#F5EBDD_0%,#E8D6B9_55%,#DCC5A1_100%)]">
            <span className="absolute left-5 top-5 h-2 w-2 rotate-12 rounded-sm bg-gold/50" />
            <span className="absolute right-8 top-7 h-1.5 w-1.5 rotate-45 bg-[#0D1526]/50" />
            <span className="absolute bottom-5 right-5 h-2 w-2 rounded-full bg-[#7FA36A]/70" />
            <span className="absolute left-1/2 top-1/2 flex h-[96px] w-[96px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#0D1526] bg-[#F7F1E8] text-[#4F7347]">
              <Sprout size={48} strokeWidth={1.5} />
            </span>
            <span className="absolute bottom-4 left-[calc(50%-72px)] flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#0D1526] bg-[#DFF0D5] text-[#203223]">
              <Check size={22} strokeWidth={1.8} />
            </span>
            <span className="absolute right-[calc(50%-76px)] top-4 flex h-12 min-w-12 items-center justify-center rounded-full border-2 border-[#0D1526] bg-[#FFF8D9] px-2 text-[15px] font-semibold text-[#20201D]">
              +1
            </span>
          </div>

          <div className="px-7 pb-7 pt-6 text-center">
            <div className="mb-2 flex items-center justify-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-gold">
              <Sparkles size={12} /> Régularité comptable
            </div>
            <h2 className="text-[25px] font-semibold tracking-[-0.035em] text-[#252522]">{title}</h2>
            <p className="mx-auto mt-2 inline-flex rounded-full bg-[#EEEDEA] px-3 py-1 text-[12px] font-medium text-[#66645F]">{status}</p>
            <p className="mx-auto mt-5 max-w-[31ch] text-[13px] leading-5 text-[#65635E]">{description}</p>
            <Link href={dossierId ? `/comptable-pro/dossiers/${dossierId}/achats` : "/achats"} onClick={() => setOpen(false)} className="mt-6 inline-flex h-11 items-center justify-center rounded-[12px] bg-gold px-5 text-[13px] font-semibold text-white transition-colors hover:bg-[#B47F3E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/45 focus-visible:ring-offset-2">
              {streak.activeThisWeek ? "Voir mes documents" : "Ajouter un document"}
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
