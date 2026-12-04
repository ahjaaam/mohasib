import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-api";
export async function POST() {
  const { response } = await requireAdminApi();
  if (response) return response;
  return NextResponse.json({ message: "Configurez le statut Essai et sa date de fin depuis Abonnement et accès du compte." }, { status: 410 });
}
