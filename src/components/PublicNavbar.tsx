"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import SidebarLogo from "@/components/SidebarLogo";
import SolutionsMenu from "@/components/SolutionsMenu";
import { appUrl } from "@/lib/public-urls";
import { businessServiceSolutions } from "@/lib/business-services";
import { solutions, assistantSolution, solutionPath } from "@/lib/solutions";
import styles from "./PublicNavbar.module.css";

export default function PublicNavbar({ reserveSpace = true, variant = "default" }: { reserveSpace?: boolean; variant?: "default" | "minimal" | "home" } = {}) {
  const isHome = variant === "home";
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const header = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!header.current?.contains(event.target as Node)) setOpen(false);
    }
    const desktop = window.matchMedia("(min-width: 1101px)");
    function closeOnDesktop() { if (desktop.matches) setOpen(false); }
    document.addEventListener("pointerdown", dismiss);
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      desktop.removeEventListener("change", closeOnDesktop);
    };
  }, [open]);

  return (
    <>
      <header ref={header} onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }} onKeyDown={(event) => {
        if (event.key === "Escape" && open && !event.defaultPrevented) {
          setOpen(false);
          trigger.current?.focus();
        }
      }} className={`${styles.topbar} ${variant === "default" ? "" : styles[variant]}`}>
        <div className={styles.brandAndMenu}>
          <SidebarLogo compact color="var(--color-workspace-navigation-logo)" href="/" className={styles.logo} ariaLabel="Mohasib — Accueil" />
        </div>
        <button ref={trigger} type="button" className={styles.menuToggle} aria-expanded={open} aria-controls={menuId} aria-label={open ? "Fermer le menu" : "Ouvrir le menu"} onClick={() => setOpen(!open)}>
          {open ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
        </button>
        <div id={menuId} className={`${styles.menuPanel} ${open ? styles.menuOpen : ""}`} onClick={(event) => {
          if ((event.target as Element).closest("a")) setOpen(false);
        }}>
          {!isHome && (
            <nav className={styles.navigation} aria-label="Navigation principale">
              <SolutionsMenu links={[...solutions, assistantSolution, ...businessServiceSolutions].map(({ slug, label, short }) => ({ href: solutionPath(slug), label, short }))} />
              <Link href="/integrations">Intégrations</Link>
            </nav>
          )}
          {!isHome && <Link href="/demo" className={`${styles.login} ${styles.demoLink}`}>Voir une démo</Link>}
          <div className={styles.actions}>
            <a href={appUrl("/connexion")} className={styles.login}>Se connecter</a>
            <a href={appUrl("/inscription")} className={styles.login}>S’inscrire</a>
          </div>
        </div>
      </header>
      {reserveSpace && variant === "default" && <div className={styles.spacer} aria-hidden="true" />}
    </>
  );
}
