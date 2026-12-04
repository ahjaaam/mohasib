import "server-only";
export const ADMIN_PAGE_SIZE = 50;
export function adminPage(value?: string) { const page = Number(value); return Number.isSafeInteger(page) && page > 0 ? Math.min(page, 100_000) : 1; }
export function adminSearch(value?: string) { return (value ?? "").trim().replace(/[,%_().\\]/g, " ").slice(0, 200); }
// Aggregations and exports must not silently stop at PostgREST's row cap.
export async function allAdminRows<T>(query: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 500) {
    const result = await query(from, from + 499);
    if (result.error) throw new Error(result.error.message);
    rows.push(...(result.data ?? []));
    if ((result.data?.length ?? 0) < 500) return rows;
  }
}
