"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
export default function AdminDemoControls({ id, status, notes, companyId }: { id: string; status: string; notes: string | null; companyId: string | null }) {
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false); const router = useRouter();
  return <form className="space-y-2" onSubmit={async event => {
    event.preventDefault(); const body = Object.fromEntries(new FormData(event.currentTarget)); setBusy(true); setMessage("");
    try { const response = await fetch(`/api/admin/demos/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); const data = await response.json(); if (!response.ok) throw new Error(data.message); setMessage("Enregistré"); router.refresh(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Enregistrement impossible"); } finally { setBusy(false); }
  }}><label className="block text-xs">Statut<select name="status" defaultValue={status || "nouveau"} className="input mt-1">{["nouveau", "contacté", "finalisé", "cancelled"].map(value => <option key={value}>{value}</option>)}</select></label><label className="block text-xs">Notes internes<textarea name="admin_notes" maxLength={5000} defaultValue={notes || ""} className="input mt-1" /></label><label className="block text-xs">Compte associé (identifiant)<input name="company_id" defaultValue={companyId || ""} className="input mt-1" placeholder="UUID du compte, facultatif" /></label><button disabled={busy} className="rounded-lg bg-slate-900 px-3 py-2 text-xs text-white disabled:opacity-50">{busy ? "Enregistrement…" : "Enregistrer"}</button>{message && <p role="status" className="text-xs">{message}</p>}</form>;
}
