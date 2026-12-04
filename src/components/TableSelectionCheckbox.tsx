"use client";

import { Check, Minus } from "lucide-react";

export default function TableSelectionCheckbox({
  checked,
  indeterminate = false,
  onChange,
  label,
  tone = "gold",
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  label: string;
  tone?: "gold" | "neutral";
}) {
  const active = checked || indeterminate;

  return (
    <label className="relative inline-flex h-4 w-4 cursor-pointer items-center justify-center">
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        aria-label={label}
        className="peer absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0"
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none flex h-3.5 w-3.5 items-center justify-center border transition-colors peer-focus-visible:border-[#525866] peer-focus-visible:ring-2 peer-focus-visible:ring-[#525866]/20 ${
          active
            ? tone === "neutral" ? "border-[#4B5563] bg-[#4B5563] text-white" : "border-gold bg-gold text-white"
            : "border-[#9CA3AF] bg-white text-transparent peer-hover:border-[#6B7280]"
        }`}
      >
        {indeterminate ? <Minus size={10} strokeWidth={2.5} /> : <Check size={10} strokeWidth={2.5} />}
      </span>
    </label>
  );
}
