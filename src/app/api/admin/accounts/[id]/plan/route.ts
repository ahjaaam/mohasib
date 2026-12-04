import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-api";

export async function POST() {
  const { response } = await requireAdminApi();
  if (response) return response;
  return NextResponse.json({
    message: "Les anciens packages ont été retirés. Utilisez l’offre Gratuit, Essentiel, Business ou sur mesure du compte.",
  }, { status: 410 });
}
