"use client";

import { VStack } from "@astryxdesign/core/VStack";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import toast from "react-hot-toast";
import { translateError } from "@/lib/errors";
import Switch from "@/components/Switch";

interface Props {
  onSaved?: () => void;
  userId: string;
  company: any;
}

const COLOR_PRESETS = [
  { label: "Gold", value: "#C8924A" },
  { label: "Navy", value: "#0D1526" },
  { label: "Emerald", value: "#059669" },
  { label: "Slate", value: "#475569" },
  { label: "Rose", value: "#E11D48" },
];

export default function ApparenceTab({ userId, company, onSaved }: Props) {
  const supabase = createClient();
  const router = useRouter();
  const [saving, setSaving] = useState(false);

  const [color, setColor] = useState(company.invoice_color ?? "#C8924A");
  const [shows, setShows] = useState({
    show_logo: company.show_logo ?? true,
    show_cnss: company.show_cnss ?? true,
    show_capital: company.show_capital ?? false,
    show_rib: company.show_rib ?? true,
    show_mentions: company.show_mentions ?? true,
    show_page_number: company.show_page_number ?? true,
  });

  const toggleShow = (k: keyof typeof shows) => setShows(s => ({ ...s, [k]: !s[k] }));

  async function save() {
    setSaving(true);
    try {
      const { data, error } = await supabase.from("companies").update({
        invoice_color: color,
        ...shows,
      }).eq("user_id", userId).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Entreprise introuvable. Rechargez la page avant de réessayer.");
      router.refresh();
      onSaved?.();
      toast.success("Apparence enregistrée");
    } catch (error) {
      toast.error(translateError(error));
    } finally {
      setSaving(false);
    }
  }

  const Toggle = ({ k, label }: { k: keyof typeof shows; label: string }) => (
    <div className="flex min-h-14 items-center justify-between gap-4 border-b border-[rgba(0,0,0,0.05)] py-2 last:border-0">
      <span className="text-[12.5px] text-[#1A1A2E]">{label}</span>
      <Switch checked={shows[k]} onCheckedChange={() => toggleShow(k)} label={label} />
    </div>
  );

  return (
    <VStack gap={6}>
      {/* Color */}
      <VStack as="section">
        <h3 className="mb-4 border-b border-astryx-border pb-2 text-sm font-semibold text-astryx-text">Couleur de vos factures</h3>
        <p className="text-[11.5px] text-[#9CA3AF] mb-4">Cette couleur sera utilisée sur vos factures</p>
        <div className="flex items-center gap-2 flex-wrap mb-3">
          {COLOR_PRESETS.map(p => (
            <button
              key={p.value}
              onClick={() => setColor(p.value)}
              title={p.label}
              className={`w-8 h-8 rounded-full border-2 transition-all ${color === p.value ? "border-[#1A1A2E] scale-110" : "border-transparent"}`}
              style={{ backgroundColor: p.value }}
            />
          ))}
          <div className="flex items-center gap-2 ml-2">
            <input
              type="color"
              value={color}
              onChange={e => setColor(e.target.value)}
              aria-label="Choisir une couleur personnalisée"
              className="w-8 h-8 shrink-0 cursor-pointer overflow-hidden rounded-full border-0 bg-transparent p-0 [&::-moz-color-swatch]:rounded-full [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-full [&::-webkit-color-swatch]:border-0"
            />
            <input
              className="input w-[100px]"
              value={color}
              onChange={e => setColor(e.target.value)}
              placeholder="#C8924A"
            />
          </div>
        </div>
        <div className="flex items-center gap-2 mt-2">
          <div className="w-4 h-4 rounded" style={{ backgroundColor: color }} />
          <span className="text-[11.5px] text-[#6B7280]">Aperçu de la couleur sur vos factures</span>
        </div>
      </VStack>

      {/* Show/Hide */}
      <VStack as="section">
        <h3 className="mb-4 border-b border-astryx-border pb-2 text-sm font-semibold text-astryx-text">Éléments affichés sur les factures</h3>
        <Toggle k="show_logo" label="Afficher le logo" />
        <Toggle k="show_cnss" label="Afficher le numéro CNSS" />
        <Toggle k="show_capital" label="Afficher le capital social" />
        <Toggle k="show_rib" label="Afficher le RIB bancaire" />
        <Toggle k="show_mentions" label="Afficher les mentions légales" />
        <Toggle k="show_page_number" label="Afficher le numéro de page" />
      </VStack>

      <button onClick={save} disabled={saving} className="btn btn-gold self-start justify-center py-2.5 disabled:opacity-60">
        {saving ? "Enregistrement..." : "Enregistrer l'apparence"}
      </button>
    </VStack>
  );
}
