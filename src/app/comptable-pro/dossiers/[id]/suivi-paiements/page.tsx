import { redirect } from "next/navigation";

export default async function LegacyDossierPaymentsPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ id }, { tab }] = await Promise.all([params, searchParams]);
  redirect(`/comptable-pro/dossiers/${id}/${tab === "suppliers" ? "a-payer" : "recouvrement"}`);
}
