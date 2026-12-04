import { NextRequest, NextResponse } from "next/server";
import { getCustomerReceivables } from "@/lib/customer-receivables.server";

export async function GET(request: NextRequest) {
  // Historical snapshots need a separate event-based reconstruction contract.
  if (request.nextUrl.searchParams.has("as_of")) {
    return NextResponse.json({ error: "Seuls les soldes actuels sont disponibles." }, { status: 400 });
  }
  const result = await getCustomerReceivables(request.nextUrl.searchParams.get("dossier_id") || null);
  return NextResponse.json(result, {
    status: result.status === "forbidden" ? 403 : result.status === "unavailable" ? 503 : 200,
    headers: { "Cache-Control": "private, no-store" },
  });
}
