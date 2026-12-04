import ClientProfile from "../ClientProfile";

export default async function ClientPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  return <ClientProfile key={clientId} clientId={clientId} />;
}
