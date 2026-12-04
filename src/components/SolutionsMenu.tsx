"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { businessSegments } from "@/lib/segments";
import { SOLUTION_ARTWORK } from "@/lib/solution-artwork";
import styles from "./SolutionsMenu.module.css";

export default function SolutionsMenu({ links }: { links: { href: string; label: string; short: string }[] }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div ref={root} className={styles.root} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <button ref={trigger} type="button" className={styles.trigger} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        Solutions <ChevronDown size={12} aria-hidden="true" className={open ? styles.rotated : undefined} />
      </button>
      <div id={panelId} className={styles.panel} hidden={!open}>
        <section className={styles.featureSection} aria-labelledby={`${panelId}-features`}>
          <h2 id={`${panelId}-features`} className={styles.sectionTitle}>Par fonctionnalité</h2>
          <div className={styles.grid}>
            {[...links, {
              href: "/solutions/pre-comptabilite",
              label: "Pré-comptabilité",
              short: "Des dossiers clairs, prêts pour votre comptable.",
            }].map((solution) => {
              const artwork = SOLUTION_ARTWORK[solution.href];
              return (
              <Link key={solution.href} href={solution.href} className={styles.feature} onClick={() => setOpen(false)}>
                {artwork && <Image src={artwork} width={56} height={48} alt="" className={styles.icon} />}
                <span className={styles.featureText}>
                  <span className={styles.featureTitle}>{solution.label}</span>
                  <small>{solution.short}</small>
                </span>
              </Link>
              );
            })}
          </div>
        </section>
        <section className={styles.segmentSection} aria-labelledby={`${panelId}-segments`}>
          <h2 id={`${panelId}-segments`} className={styles.sectionTitle}>Par profil d’entreprise</h2>
          <div className={styles.segmentLinks}>
            {businessSegments.map(({ slug, label, short }) => (
              <Link key={slug} href={`/solutions/${slug}`} className={styles.segmentLink} onClick={() => setOpen(false)}>
                <span className={styles.featureTitle}>{label}</span>
                <small>{short}</small>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
