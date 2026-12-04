export const dynamic = "force-dynamic";
export const metadata = { title: "Recouvrement | Mohasib" };

import PaymentTrackingPage from "@/app/(app)/suivi-paiements/PaymentTrackingPage";

export default async function Page({ searchParams }: { searchParams: Promise<{ echeance?: string | string[] }> }) {
  return <PaymentTrackingPage mode="clients" dueFilter={(await searchParams).echeance} />;
}
