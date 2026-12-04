import Link from "next/link";
export function AdminError({ message = "Les données n’ont pas pu être chargées. Réessayez ou vérifiez les migrations de la base." }: { message?: string }) {
  return <p role="alert" className="my-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{message}</p>;
}
export function AdminEmpty({ children = "Aucun résultat pour ces filtres." }: { children?: React.ReactNode }) {
  return <p className="rounded-xl border border-dashed border-slate-200 bg-white p-10 text-center text-sm text-slate-500">{children}</p>;
}
export function AdminPagination({ page, total, size = 50, base, filters }: { page: number; total: number; size?: number; base: string; filters: Record<string, string | undefined> }) {
  const url = (value: number) => {
    const params = new URLSearchParams(Object.entries(filters).filter(([key, value]) => key !== "page" && value !== undefined) as [string, string][]);
    params.set("page", String(value)); return `${base}?${params}`;
  };
  return <nav aria-label="Pagination" className="mt-4 flex items-center justify-between gap-3 text-xs text-slate-500"><span>{total} résultat(s) · page {page} / {Math.max(1, Math.ceil(total / size))}</span><div className="flex gap-4">{page > 1 && <Link className="font-semibold text-slate-900" href={url(page - 1)}>← Précédente</Link>}{page * size < total && <Link className="font-semibold text-slate-900" href={url(page + 1)}>Suivante →</Link>}</div></nav>;
}
