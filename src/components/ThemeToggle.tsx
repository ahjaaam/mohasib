"use client";

import { Moon } from "lucide-react";
import { useThemeMode } from "@/lib/theme-mode";

export default function ThemeToggle() {
  const dark = useThemeMode() === "dark";
  function toggle() {
    const theme = dark ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("mohasib-theme", theme); } catch { /* Storage is optional. */ }
    window.dispatchEvent(new Event("mohasib:theme"));
  }
  return <button type="button" onClick={toggle} aria-label="Mode sombre" role="switch" aria-checked={dark} className="sidebar-account-action mt-1.5 flex min-h-11 w-full items-center gap-2.5 px-2 py-2 text-left text-[12.5px] text-[#303644] transition-colors hover:bg-[#F4F3ED] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold">
    <span className="flex h-7 w-7 items-center justify-center border border-[#E5E5E0] bg-[#FAFAF7] text-[#777E8B]"><Moon size={13} /></span>
    <span className="flex-1 font-semibold">Mode sombre</span>
    <span aria-hidden="true" className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border ${dark ? "border-gold bg-gold" : "border-[#D7DADF] bg-[#E5E7EB]"}`}>
      <span className={`h-3.5 w-3.5 rounded-full bg-white transition-transform motion-reduce:transition-none ${dark ? "translate-x-[18px]" : "translate-x-[2px]"}`} />
    </span>
  </button>;
}
