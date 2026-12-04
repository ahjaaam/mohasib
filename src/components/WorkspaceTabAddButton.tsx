"use client";

import { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Plus } from "lucide-react";

type TabDestination = {
  href: string;
  label: string;
  icon: LucideIcon;
};

export default function WorkspaceTabAddButton({ items, onSelect }: {
  items: TabDestination[];
  onSelect: (href: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const destinations = items.filter((item, index) => items.findIndex(candidate => candidate.label === item.label) === index);

  useEffect(() => {
    if (!open) return;
    function closeOnOutsidePress(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsidePress);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePress);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return <div ref={containerRef} className="workspace-tab-add">
    <button
      type="button"
      aria-label="Ajouter un onglet"
      aria-haspopup="menu"
      aria-expanded={open}
      title="Ajouter un onglet"
      onClick={() => setOpen(current => !current)}
      className="workspace-tab-add__button"
    >
      <Plus size={17} aria-hidden="true" />
    </button>
    {open && <div role="menu" aria-label="Ajouter un onglet" className="workspace-tab-add__menu">
      {destinations.map(({ href, label, icon: Icon }) => <button
        key={href}
        type="button"
        role="menuitem"
        onClick={() => { setOpen(false); onSelect(href); }}
        className="workspace-tab-add__item"
      >
        <Icon size={15} aria-hidden="true" />
        <span>{label}</span>
      </button>)}
    </div>}
  </div>;
}
