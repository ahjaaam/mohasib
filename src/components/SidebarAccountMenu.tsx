"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Avatar } from "@astryxdesign/core/Avatar";
import { SettingsLink } from "@/components/SettingsPopupProvider";
import { BriefcaseBusiness, ChevronLeft, ChevronRight, LogOut, ScrollText, Settings } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { usePlanEntitlements } from "@/hooks/usePlanEntitlements";
import ThemeToggle from "@/components/ThemeToggle";

type Props = {
  collapsed?: boolean;
  variant?: "sidebar" | "topbar";
  userName?: string | null;
  userEmail?: string | null;
  roleLabel?: string | null;
  settingsHref?: string;
  dossiersHref?: string;
  onSignOut: () => void | Promise<void>;
  onToggleSidebar?: () => void;
};

export default function SidebarAccountMenu({
  collapsed = false,
  variant = "sidebar",
  userName,
  userEmail,
  roleLabel,
  settingsHref = "/parametres",
  dossiersHref,
  onSignOut,
  onToggleSidebar,
}: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { isOwner } = usePermissions();
  const entitlements = usePlanEntitlements();
  const displayName = userName?.trim() || userEmail?.trim() || "Utilisateur";
  const topbar = variant === "topbar";

  useEffect(() => {
    if (!open) return;

    function closeOnPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", closeOnPointerDown);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnPointerDown);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className={topbar ? "relative me-2 shrink-0" : "relative flex-shrink-0 border-t border-black/[0.08] px-2 pb-3 pt-2"}
    >
      <div className={`flex items-center ${!topbar && collapsed ? "flex-col gap-1" : "gap-1"}`}>
        <Avatar
          name={displayName}
          size={40}
          shape="circle"
          className={topbar ? "app-topbar-avatar" : undefined}
          tooltip={false}
          onClick={() => setOpen((current) => !current)}
          aria-label="Ouvrir le menu du profil"
          aria-expanded={open}
        />

        {!topbar && onToggleSidebar && <button
          type="button"
          onClick={onToggleSidebar}
          title={collapsed ? "Développer la navigation" : "Réduire la navigation"}
          aria-label={collapsed ? "Développer la navigation" : "Réduire la navigation"}
          className="flex h-8 w-7 flex-shrink-0 items-center justify-center border border-black/10 bg-white/70 text-[#5D584E] transition-colors hover:bg-white hover:text-[#111621] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
        >
          {collapsed ? <ChevronRight size={13} strokeWidth={2.2} /> : <ChevronLeft size={13} strokeWidth={2.2} />}
        </button>}
      </div>

      {open && (
        <div className={`sidebar-account-popover absolute z-[70] w-[270px] border border-[#DADAD5] bg-white p-2 text-[#303644] shadow-[0_18px_42px_rgba(13,21,38,0.18)] ${
          topbar
            ? "right-0 top-[calc(100%+8px)]"
            : collapsed
            ? "bottom-3 left-[calc(100%+8px)]"
            : "bottom-[calc(100%+8px)] left-2"
        }`}>
          <div className="flex items-center border-b border-[#ECECE8] px-2 py-2.5">
            <span className="min-w-0">
              <span className="block truncate text-[12.5px] font-bold text-[#1A1A2E]">{displayName}</span>
              {roleLabel && <span className="mt-0.5 block truncate text-[10.5px] text-[#777E8B]">{roleLabel}</span>}
            </span>
          </div>

          <ThemeToggle />

          <SettingsLink
            href={settingsHref}
            onClick={() => {
              rootRef.current?.querySelector("button")?.focus();
              setOpen(false);
            }}
            className="sidebar-account-action mt-1.5 flex items-center gap-2.5 px-2 py-2 text-[12.5px] transition-colors hover:bg-[#F4F3ED]"
          >
            <span className="flex h-7 w-7 items-center justify-center border border-[#E5E5E0] bg-[#FAFAF7] text-[#777E8B]">
              <Settings size={13} />
            </span>
            <span>
              <span className="block font-semibold">Paramètres</span>
              <span className="mt-0.5 block text-[9.5px] text-[#9297A0]">Profil, entreprise et préférences</span>
            </span>
          </SettingsLink>

          {isOwner && entitlements.plan !== "free" && (
            <Link
              href="/journal-audit"
              onClick={() => setOpen(false)}
              className="sidebar-account-action flex items-center gap-2.5 px-2 py-2 text-[12.5px] transition-colors hover:bg-[#F4F3ED]"
            >
              <span className="flex h-7 w-7 items-center justify-center border border-[#E5E5E0] bg-[#FAFAF7] text-[#777E8B]">
                <ScrollText size={13} />
              </span>
              <span>
                <span className="block font-semibold">Journal d&apos;audit</span>
                <span className="mt-0.5 block text-[9.5px] text-[#9297A0]">Activité et traçabilité du compte</span>
              </span>
            </Link>
          )}

          {dossiersHref && (
            <Link
              href={dossiersHref}
              onClick={() => setOpen(false)}
              className="sidebar-account-action flex items-center gap-2.5 px-2 py-2 text-[12.5px] transition-colors hover:bg-[#F4F3ED]"
            >
              <span className="flex h-7 w-7 items-center justify-center border border-[#E5E5E0] bg-[#FAFAF7] text-[#777E8B]">
                <BriefcaseBusiness size={13} />
              </span>
              <span>
                <span className="block font-semibold">Dossiers</span>
                <span className="mt-0.5 block text-[9.5px] text-[#9297A0]">Gérer les dossiers clients</span>
              </span>
            </Link>
          )}

          <div className="my-1 border-t border-[#ECECE8]" />
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="sidebar-account-action flex w-full items-center gap-2.5 px-2 py-2 text-left text-[12px] text-[#B42318] transition-colors hover:bg-[#FFF1F0]"
          >
            <span className="flex h-7 w-7 items-center justify-center">
              <LogOut size={13} />
            </span>
            Se déconnecter
          </button>
        </div>
      )}
    </div>
  );
}
