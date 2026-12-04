import { csvResponse } from "@/lib/admin-data";
import { requireAdminApi } from "@/lib/admin-api";
import { allAdminRows } from "@/lib/admin-query";
export async function GET(_: Request, { params }: { params: Promise<{ type: string }> }) {
  const { type } = await params; const { admin, response } = await requireAdminApi(); if (response) return response;
  const table = ({ subscriptions: "subscriptions", waitlist: "fiduciaire_waitlist", "resource-leads": "resource_leads", demos: "demo_requests" } as const)[type];
  if (!table) return new Response(null, { status: 404 });
  try {
    const rows = await allAdminRows<Record<string, unknown>>((from, to) => {
      let query = admin!.from(table).select("*").order("created_at", { ascending: false }).order("id");
      if (type === "waitlist") query = query.eq("request_kind", "demo");
      return query.range(from, to);
    });
    return csvResponse(rows, `${type}-mohasib.csv`);
  } catch { return Response.json({ message: "Export indisponible. Aucun fichier partiel n’a été généré." }, { status: 500 }); }
}
