"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SettingsLink } from "@/components/SettingsPopupProvider";
import { RiArrowDownSLine, RiBuilding2Fill, RiSettings3Fill } from "react-icons/ri";

type CompanySwitcherProps = {
  companyName: string;
  companyItems?: Array<{ href: string; label: string; active?: boolean }>;
  settingsHref?: string;
};

export default function CompanySwitcher({
  companyName,
  companyItems = [],
  settingsHref = "/parametres?tab=entreprise",
}: CompanySwitcherProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  return (
    <div ref={rootRef} className="relative w-fit min-w-0 max-w-[260px] md:shrink-0">
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        aria-label={`Ouvrir le menu de ${companyName}`}
        aria-expanded={open}
        className="app-company-menu-trigger flex h-9 w-fit max-w-full min-w-0 items-center gap-2 px-2.5 transition-colors sm:px-4"
      >
        <span className="min-w-0 flex-1 truncate text-left text-[12px] font-semibold text-[color:var(--color-company-trigger-name)]">{companyName}</span>
        <RiArrowDownSLine size={18} className={`flex-shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="app-topbar-dropdown absolute left-0 top-[calc(100%+10px)] z-[70] w-[280px] p-2">
          <div className="border-b border-[#ECECE8] px-2.5 py-2">
            <div className="text-[9px] font-bold uppercase tracking-[0.7px]">Entreprise</div>
            <div className="mt-1 truncate text-[13px] font-bold text-[color:var(--color-company-menu-name)]">{companyName}</div>
          </div>
          {companyItems.map(item => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              aria-current={item.active ? "page" : undefined}
              className="mt-1 flex items-center gap-2.5 px-2.5 py-2 text-[12px] font-semibold transition-colors"
            >
              <RiBuilding2Fill size={17} className="flex-shrink-0" />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
            </Link>
          ))}
          <SettingsLink
            href={settingsHref}
            onClick={() => {
              rootRef.current?.querySelector("button")?.focus();
              setOpen(false);
            }}
            className="mt-1 flex items-center gap-2.5 border-t border-[#ECECE8] px-2.5 py-2.5 text-[12px] font-semibold transition-colors"
          >
            <RiSettings3Fill size={17} />
            Paramètres de l’entreprise
          </SettingsLink>
        </div>
      )}
    </div>
  );
}
