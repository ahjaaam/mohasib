import ClientProfile from "@/app/(app)/clients/ClientProfile";

export default async function DossierClientPage({ params }: { params: Promise<{ id: string; clientId: string }> }) {
  const { id, clientId } = await params;
  return <ClientProfile key={`${id}:${clientId}`} clientId={clientId} dossierId={id} />;
}
