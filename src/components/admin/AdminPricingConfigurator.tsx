"use client";
import { useState } from "react";
import { newPackageQuote, parsePackageQuote, resolveAccountQuote, packageLabel, type PackageQuote } from "@/lib/admin-packages";
import { SIGNUP_PLANS, type SignupPackage } from "@/lib/signup-plans";
import { useRouter } from "next/navigation";

export default function AdminPricingConfigurator({ companyId, initialConfiguration, requestedPackage }: {
  companyId: string; companyType?: string | null; initialConfiguration?: unknown; requestedPackage?: string | null;
}) {
  const router = useRouter();
  const existing = resolveAccountQuote(initialConfiguration);
  const requested = ["free", "essentiel", "business", "custom"].includes(requestedPackage ?? "") ? requestedPackage as SignupPackage : "essentiel";
  const [quote, setQuote] = useState<PackageQuote>(parsePackageQuote(initialConfiguration) ?? newPackageQuote(requested));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function save(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/admin/accounts/${companyId}/pricing`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(quote) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Enregistrement impossible");
      setMessage("Offre enregistrée. Appliquez-la dans Abonnement et accès pour modifier les droits et démarrer la période."); router.refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Enregistrement impossible"); }
    finally { setBusy(false); }
  }
  return <section className="rounded-xl border border-[#C8924A]/30 bg-white p-5">
    <h2 className="text-sm font-bold">Offre et tarif</h2>
    <p className="mt-1 text-xs text-gray-500">Formule demandée : <b>{packageLabel(requestedPackage)}</b>. Enregistrer prépare la prochaine activation ou le prochain renouvellement ; les périodes déjà enregistrées restent conservées.</p>
    {existing?.legacy && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Ancien tarif conservé : {existing.monthly} DH/mois · {existing.annual} DH/an. Le renouvellement utilise ce tarif tant que vous n’enregistrez pas une nouvelle offre.</p>}
    <form onSubmit={save} className="mt-4 space-y-4">
      <label className="block text-xs font-semibold">Formule approuvée<select className="input mt-1" value={quote.packageId} onChange={e => setQuote(newPackageQuote(e.target.value as SignupPackage))}>
        {SIGNUP_PLANS.map(plan => <option key={plan.id} value={plan.id}>{plan.name} · {plan.price} DH/mois</option>)}<option value="custom">Sur mesure</option>
      </select></label>
      <div className="grid gap-3 sm:grid-cols-2">
        {([['monthly', 'Montant mensuel TTC (DH)'], ['annual', 'Montant annuel TTC (DH)']] as const).map(([key, label]) => <label key={key} className="text-xs font-semibold">{label}<input className="input mt-1" type="number" min="0" step="0.01" required readOnly={quote.packageId !== "custom"} value={quote[key]} onChange={e => setQuote({ ...quote, [key]: Number(e.target.value) })} /></label>)}
      </div>
      <p className="text-xs text-gray-500">Formules du catalogue : remise annuelle de 20 %. Sur mesure : montants mensuel et annuel négociés explicitement.</p>
      <div className="grid gap-3 sm:grid-cols-4">{([['ocr', 'OCR / mois'], ['users', 'Utilisateurs'], ['dossiers', 'Dossiers'], ['storage', 'Stockage Go']] as const).map(([key, label]) => <label key={key} className="text-xs font-semibold">{label}<input className="input mt-1" required readOnly={quote.packageId !== "custom"} type="number" min={key === 'users' ? 1 : -1} value={quote.limits[key]} onChange={e => setQuote({ ...quote, limits: { ...quote.limits, [key]: Number(e.target.value) } })} /></label>)}</div>
      <div className="flex flex-wrap gap-4">{([['bank', 'Import bancaire'], ['exports', 'Exports comptables'], ['avoirs', 'Avoirs']] as const).map(([key, label]) => <label key={key} className="flex items-center gap-2 text-xs"><input type="checkbox" disabled={quote.packageId !== "custom"} checked={quote.limits[key]} onChange={e => setQuote({ ...quote, limits: { ...quote.limits, [key]: e.target.checked } })} />{label}</label>)}</div>
      <label className="block text-xs font-semibold">Motif / référence du devis<input className="input mt-1" required maxLength={1000} value={quote.reason} onChange={e => setQuote({ ...quote, reason: e.target.value })} /></label>
      <button disabled={busy} className="rounded-lg bg-[#0D1526] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">{busy ? "Enregistrement…" : "Enregistrer l’offre"}</button>
      {message && <p role="status" className="rounded-lg bg-slate-50 p-3 text-xs">{message}</p>}
    </form>
  </section>;
}
