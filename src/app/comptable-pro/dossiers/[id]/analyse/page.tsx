import { Suspense } from "react";
import InsightsPage from "@/app/(app)/analyse/InsightsPage";

export const metadata = { title: "Analyse | Mohasib" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Suspense><InsightsPage dossierId={id} /></Suspense>;
}
