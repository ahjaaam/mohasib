import SupplierProfile from "@/app/(app)/achats/fournisseurs/SupplierProfile";

export default async function DossierSupplierPage({ params }: { params: Promise<{ id: string; supplierId: string }> }) {
  const { id, supplierId } = await params;
  return <SupplierProfile key={`${id}:${supplierId}`} supplierId={supplierId} dossierId={id} />;
}
