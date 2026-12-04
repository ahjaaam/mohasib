import SupplierProfile from "../SupplierProfile";

export default async function SupplierPage({ params }: { params: Promise<{ supplierId: string }> }) {
  const { supplierId } = await params;
  return <SupplierProfile key={supplierId} supplierId={supplierId} />;
}
