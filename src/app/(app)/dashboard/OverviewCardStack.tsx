"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Activity, ArrowLeft, ArrowRight, Landmark, Sparkles, TriangleAlert } from "lucide-react";

type OverviewCardStackProps = {
  revenue: number;
  cashIn: number;
  cashOut: number;
  netCash: number;
  clientCount: number;
  transactionCount: number;
  totalReceivable: number;
  overdueInvoiceCount: number;
  totalPayable: number;
  overdueSupplierCount: number;
};

type OverviewSlide = {
  title: string;
  icon: ReactNode;
  href: string;
  linkLabel: string;
  content: ReactNode;
};

function formatMad(value: number) {
  return `${value.toLocaleString("fr-MA", { maximumFractionDigits: 0 })} MAD`;
}

function plural(value: number, singular: string, pluralForm = `${singular}s`) {
  return `${value} ${value === 1 ? singular : pluralForm}`;
}

export default function OverviewCardStack({
  revenue,
  cashIn,
  cashOut,
  netCash,
  clientCount,
  transactionCount,
  totalReceivable,
  overdueInvoiceCount,
  totalPayable,
  overdueSupplierCount,
}: OverviewCardStackProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [dragOffset, setDragOffset] = useState(0);
  const [isAnimating, setIsAnimating] = useState(false);
  const pointerStart = useRef<number | null>(null);
  const animationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const totalMovement = cashIn + cashOut;
  const averageMovement = transactionCount > 0 ? totalMovement / transactionCount : 0;

  const slides: OverviewSlide[] = [
    {
      title: "Vue d’ensemble",
      icon: <Sparkles size={14} />,
      href: "/transactions",
      linkLabel: "Consulter les mouvements",
      content: (
        <>
          <p className="max-w-[34ch] text-[13px] leading-[1.65] text-[#30302E]">
            <strong className="font-semibold">{formatMad(revenue)}</strong> facturés, <strong className="font-semibold">{formatMad(cashIn)}</strong> encaissés et <strong className="font-semibold">{formatMad(cashOut)}</strong> de sorties.
          </p>
          <p className="mt-2 text-[12.5px] leading-5 text-[#5F5F5B]">
            Flux net&nbsp;: <strong className={`font-medium ${netCash < 0 ? "text-gold" : "text-[#39745A]"}`}>{netCash >= 0 ? "+" : ""}{formatMad(netCash)}</strong>
          </p>
          <p className="mt-auto pt-4 text-[11px] text-[#686864]">
            {plural(clientCount, "client enregistré")} · {plural(transactionCount, "mouvement")}
          </p>
        </>
      ),
    },
    {
      title: "Trésorerie de la période",
      icon: <Landmark size={14} />,
      href: "/transactions",
      linkLabel: "Voir le détail de trésorerie",
      content: (
        <>
          <p className="max-w-[34ch] text-[13px] leading-[1.65] text-[#30302E]">
            Les encaissements atteignent <strong className="font-semibold">{formatMad(cashIn)}</strong>, contre <strong className="font-semibold">{formatMad(cashOut)}</strong> de décaissements.
          </p>
          <p className="mt-2 text-[12.5px] leading-5 text-[#5F5F5B]">
            Variation sur la période&nbsp;: <strong className={`font-medium ${netCash < 0 ? "text-gold" : "text-[#39745A]"}`}>{netCash >= 0 ? "+" : ""}{formatMad(netCash)}</strong>
          </p>
          <p className="mt-auto pt-4 text-[11px] text-[#686864]">Selon les mouvements bancaires enregistrés</p>
        </>
      ),
    },
    {
      title: "Activité",
      icon: <Activity size={14} />,
      href: "/clients",
      linkLabel: "Consulter les clients",
      content: (
        <>
          <p className="max-w-[34ch] text-[13px] leading-[1.65] text-[#30302E]">
            Votre espace compte <strong className="font-semibold">{plural(clientCount, "client enregistré")}</strong> et <strong className="font-semibold">{plural(transactionCount, "mouvement")}</strong> sur la période.
          </p>
          <p className="mt-2 text-[12.5px] leading-5 text-[#5F5F5B]">
            Montant moyen par mouvement&nbsp;: <strong className="font-medium text-[#4A4A47]">{formatMad(averageMovement)}</strong>
          </p>
          <p className="mt-auto pt-4 text-[11px] text-[#686864]">Une lecture rapide de votre volume d’activité</p>
        </>
      ),
    },
    {
      title: "À surveiller",
      icon: <TriangleAlert size={14} />,
      href: "/recouvrement",
      linkLabel: "Ouvrir le recouvrement",
      content: (
        <>
          <p className="max-w-[34ch] text-[13px] leading-[1.65] text-[#30302E]">
            {overdueInvoiceCount > 0 ? <><strong className="font-semibold text-gold">{plural(overdueInvoiceCount, "facture client en retard", "factures clients en retard")}</strong>, avec {formatMad(totalReceivable)} restant à encaisser.</> : <>Aucune facture client n’est en retard.</>}
          </p>
          <p className="mt-2 text-[12.5px] leading-5 text-[#5F5F5B]">
            {overdueSupplierCount > 0 ? <>{plural(overdueSupplierCount, "facture fournisseur arrive", "factures fournisseurs arrivent")} aussi à échéance.</> : <>Aucun retard fournisseur à signaler.</>}
          </p>
          <p className="mt-auto pt-4 text-[11px] text-[#686864]">{formatMad(totalPayable)} restant à payer aux fournisseurs</p>
        </>
      ),
    },
  ];

  useEffect(() => () => {
    if (animationTimer.current) clearTimeout(animationTimer.current);
  }, []);

  const normalizedIndex = (index: number) => (index + slides.length) % slides.length;

  const animateTo = (index: number, exitDirection: -1 | 1) => {
    if (isAnimating) return;
    const targetIndex = normalizedIndex(index);
    setIsAnimating(true);
    setDragOffset(exitDirection * 480);
    animationTimer.current = setTimeout(() => {
      setActiveIndex(targetIndex);
      setDragOffset(0);
      setIsAnimating(false);
      animationTimer.current = null;
    }, 190);
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (isAnimating || (event.target as HTMLElement).closest("a, button")) return;
    pointerStart.current = event.clientX;
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerStart.current === null) return;
    setDragOffset(Math.max(-110, Math.min(110, event.clientX - pointerStart.current)));
  };

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (pointerStart.current === null) return;
    const finalOffset = Math.max(-110, Math.min(110, event.clientX - pointerStart.current));
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (finalOffset <= -42) animateTo(activeIndex + 1, -1);
    else if (finalOffset >= 42) animateTo(activeIndex - 1, 1);
    else setDragOffset(0);
    pointerStart.current = null;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      animateTo(activeIndex + 1, -1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      animateTo(activeIndex - 1, 1);
    }
  };

  const activeSlide = slides[activeIndex];
  const revealedIndex = normalizedIndex(activeIndex + (dragOffset > 0 ? -1 : 1));
  const revealedSlide = slides[revealedIndex];

  return (
    <div
      className="relative isolate h-full min-h-[238px] min-w-0 touch-pan-y select-none outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2"
      role="region"
      aria-roledescription="carousel"
      aria-label="Aperçu financier"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-1.5 inset-y-0 z-0 origin-center rotate-[0.9deg] border border-black/[0.055] bg-[#F0F0EC]" />

      <article aria-hidden="true" className="pointer-events-none absolute inset-x-1 inset-y-0 z-10 flex origin-center rotate-[-0.65deg] flex-col overflow-hidden border border-black/[0.065] bg-[#F6F6F2] p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 text-[#6A6A66]">
            <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center">{revealedSlide.icon}</span>
            <span className="truncate text-[12px] font-medium tracking-[-0.01em]">{revealedSlide.title}</span>
          </div>
          <span className="flex-shrink-0 text-[10px] font-medium tabular-nums text-[#777772]">{revealedIndex + 1} / {slides.length}</span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col opacity-90">{revealedSlide.content}</div>
        <div className="mt-3 min-h-8 border-t border-black/[0.06] pt-2.5 text-[10.5px] text-[#9A7A4B]">{revealedSlide.linkLabel}</div>
      </article>

      <article
        key={activeSlide.title}
        className={`relative z-20 flex h-full min-h-[238px] min-w-0 cursor-grab flex-col overflow-hidden border border-black/[0.16] bg-[#FAFAF8] p-5 transition-transform active:cursor-grabbing ${isAnimating || dragOffset === 0 ? "duration-200" : "duration-0"} ${dragOffset === 0 ? "hover:border-black/[0.16]" : ""}`}
        style={{ transform: `translateX(${dragOffset}px) rotate(${dragOffset / 80}deg)` }}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 text-[#747474]">
            <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center" aria-hidden="true">{activeSlide.icon}</span>
            <h2 className="truncate text-[12px] font-medium tracking-[-0.01em] text-[#555]">{activeSlide.title}</h2>
          </div>
          <span className="flex-shrink-0 text-[10px] font-medium tabular-nums text-[#686864]">{activeIndex + 1} / {slides.length}</span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col">{activeSlide.content}</div>

        <div className="mt-3 flex min-h-8 items-center justify-between gap-3 border-t border-black/[0.07] pt-2.5">
          <Link href={activeSlide.href} className="min-w-0 truncate text-[10.5px] text-[#8A6839] transition-colors hover:text-[#34230D] hover:underline">
            {activeSlide.linkLabel}
          </Link>
          <div className="flex flex-shrink-0 items-center gap-0.5">
            <button type="button" onClick={() => animateTo(activeIndex - 1, 1)} className="flex h-8 w-8 items-center justify-center text-[#686864] transition-colors hover:bg-black/[0.035] hover:text-[#222] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold" aria-label="Carte précédente">
              <ArrowLeft size={13} />
            </button>
            <button type="button" onClick={() => animateTo(activeIndex + 1, -1)} className="flex h-8 w-8 items-center justify-center text-[#686864] transition-colors hover:bg-black/[0.035] hover:text-[#222] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold" aria-label="Carte suivante">
              <ArrowRight size={13} />
            </button>
          </div>
        </div>
      </article>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{activeSlide.title}, carte {activeIndex + 1} sur {slides.length}</p>
    </div>
  );
}
