"use client";

import { useWorkspaceState, useWorkspaceDirty } from "@/hooks/useWorkspaceState";

import { useState } from "react";
import { createPortal } from "react-dom";
import { createClient } from "@/lib/supabase/client";
import { translateError } from "@/lib/errors";
import { UserPlus } from "lucide-react";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";

interface Props {
  userId: string;
  dossierId?: string;
  className?: string;
  variant?: "gold" | "outline";
  onCreated?: (client: { id: string; name: string; email: string | null }) => void | Promise<void>;
  buttonId?: string;
}

export default function AddClientModal({ userId, dossierId, className = "", variant = "gold", onCreated, buttonId }: Props) {
  const [open, setOpen] = useWorkspaceState("quick-client.open", false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supabase = createClient();

  const [form, setForm] = useWorkspaceState("quick-client.form", {
    name: "", email: "", phone: "", address: "", city: "", ice: "", rc: "", notes: "",
  });

  useWorkspaceDirty("quick-client", Object.values(form).some(value => Boolean(value)));

  function reset() {
    setForm({ name: "", email: "", phone: "", address: "", city: "", ice: "", rc: "", notes: "" });
    setError(null);
  }

  function close() {
    setOpen(false);
    reset();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const { data: client, error: err } = await supabase.from("clients").insert({
      user_id: userId,
      ...(dossierId ? { dossier_id: dossierId } : {}),
      ...form,
      email: form.email || null,
      phone: form.phone || null,
      address: form.address || null,
      city: form.city || null,
      ice: form.ice || null,
      rc: form.rc || null,
      notes: form.notes || null,
    }).select("id,name,email").single();

    setSaving(false);
    if (err) {
      setError(translateError(err));
    } else {
      close();
      await onCreated?.(client);
    }
  }

  return (
    <>
      <button id={buttonId} type="button" data-permission="invoice:create" aria-haspopup="dialog" onClick={() => setOpen(true)} className={`btn ${variant === "outline" ? "btn-outline" : "btn-gold"} ${className}`}>
        <UserPlus size={14} />
        Nouveau client
      </button>

      {/* Keep the client dialog outside the invoice dialog in the DOM so they can stack. */}
      {typeof document !== "undefined" && createPortal(
        <WorkspaceFormDrawer title="Nouveau client" open={open} saving={saving} onClose={close}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-medium text-[#6B7280]">Nom / Raison sociale *</label>
              <input className="input" required data-autofocus value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-medium text-[#6B7280]">Email</label>
                <input type="email" className="input" value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-medium text-[#6B7280]">Téléphone</label>
                <input className="input" value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-medium text-[#6B7280]">Adresse</label>
              <input className="input" value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-medium text-[#6B7280]">Ville</label>
              <input className="input" value={form.city}
                onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-medium text-[#6B7280]">ICE</label>
                <input className="input font-mono" placeholder="000 000 000 00000" value={form.ice}
                  onChange={(e) => setForm((f) => ({ ...f, ice: e.target.value }))} />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-medium text-[#6B7280]">RC</label>
                <input className="input font-mono" value={form.rc}
                  onChange={(e) => setForm((f) => ({ ...f, rc: e.target.value }))} />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-medium text-[#6B7280]">Notes</label>
              <textarea className="input min-h-[60px] resize-none" value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
            </div>

            {error && <p className="text-[12px] text-[#DC2626] bg-[#FEE2E2] px-3 py-2 rounded-lg">{error}</p>}

            <div className="flex gap-2 pt-1">
              <button type="button" onClick={close} disabled={saving}
                className="btn btn-outline flex-1 justify-center">Annuler</button>
              <button data-permission="invoice:create" type="submit" disabled={saving} className="btn btn-gold flex-1 justify-center">
                {saving ? "Enregistrement..." : "Créer le client"}
              </button>
            </div>
          </form>
        </WorkspaceFormDrawer>,
        document.body,
      )}
    </>
  );
}
