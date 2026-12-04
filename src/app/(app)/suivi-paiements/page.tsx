import { redirect } from "next/navigation";

export default async function LegacyPaymentsPage({ searchParams }: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  redirect(tab === "suppliers" ? "/a-payer" : "/recouvrement");
}
