"use client";
export default function AdminPageError({ reset }: { reset: () => void }) {
  return <div role="alert" className="rounded-xl border border-red-200 bg-white p-6"><h1 className="text-lg font-semibold">Chargement indisponible</h1><p className="mt-2 text-sm text-slate-600">Les données administratives n’ont pas pu être chargées. Vérifiez la connexion et les migrations, puis réessayez.</p><button onClick={reset} className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white">Réessayer</button></div>;
}
