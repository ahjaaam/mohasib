export const dynamic = "force-dynamic";
export const metadata = { title: "À payer | Mohasib" };

import PaymentTrackingPage from "@/app/(app)/suivi-paiements/PaymentTrackingPage";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PaymentTrackingPage mode="suppliers" dossierId={id} />;
}
